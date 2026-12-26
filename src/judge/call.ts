// 一次判定调用：同路由 + 尽量关闭 thinking + 低 max_tokens + 独立上下文。
//
// reasoning effort 不写死：先问适配器该路由支持哪些档位（`resolveModelInfo`），
// 优先选"关闭思考"档（off / none / disabled 等），没有关闭档才退到最低档。
// 这是个通用规则，不针对某台机器的路由取值。
//
// 失败语义（需求 4.5）：超时、调用失败、输出不合规 —— 一律放行，只记状态。
// 判定器不得影响正常任务推进。
//
// 超时上限默认 5s，可用环境变量 DSH_TEAM_ASPECT_JUDGE_TIMEOUT_MS 覆盖；
// Step 10 的 GUI 会把它挪到设置里。

import { buildJudgePrompt, parseJudgeOutput } from './prompt.ts';
import type { JudgeInterceptor, JudgeVerdict } from './prompt.ts';
import type { JudgeInputSnapshot } from '../context/collect.ts';

/** 默认超时（毫秒）。thinking 关不掉的路由容易慢，值太小会导致全部超时放行。 */
export const DEFAULT_JUDGE_TIMEOUT_MS = 5000;

/** 判定输出上限 token。 */
export const JUDGE_MAX_TOKENS = 512;

/** "关闭思考"档的候选标识（不同适配器叫法不同）。 */
export const OFF_EFFORT_IDS = ['off', 'none', 'disabled', 'no-think', 'nothink', 'off-think'] as const;

/** 判定调用的状态。 */
export type JudgeStatus = 'ok' | 'timeout' | 'error' | 'parse-error' | 'no-route';

/** 判定调用结果。 */
export interface JudgeCallResult {
  status: JudgeStatus;
  verdict?: JudgeVerdict;
  /** 模型原始输出（供日志排查）。 */
  raw: string;
  elapsedMs: number;
  /** 失败原因。 */
  error?: string;
  /** 本次实际使用的 reasoning effort；undefined 表示不指定（用适配器默认）。 */
  reasoningEffort?: string;
}

/** 模型路由（与当前会话同一路由）。 */
export interface JudgeRoute {
  provider: string;
  model: string;
}

/** 适配器报告的 reasoning 档位。 */
export interface ReasoningEffortInfo {
  id: string;
  name?: string;
}

/** ctx.llm 的最小形状。 */
export interface LlmLike {
  stream(options: {
    provider: string;
    model: string;
    reasoningEffort?: string;
    maxTokens?: number;
    temperature?: number;
    messages: { role: 'user'; content: { type: 'text'; text: string }[] }[];
    system?: string;
    signal?: AbortSignal;
  }): AsyncIterable<{ type: string; text?: string; reason?: { kind?: string } }>;
  /** 查询某路由的可用档位（缺少此方法时按"不指定"处理）。 */
  resolveModelInfo?(
    provider: string,
    model: string,
    signal?: AbortSignal,
  ): Promise<{ reasoning?: { efforts?: readonly ReasoningEffortInfo[]; defaultEffort?: string } }>;
}

/**
 * 从可用档位里挑一个：优先"关闭思考"档，其次最低档（efforts 由适配器从低到高排列），
 * 都没有则返回 undefined（不指定，让适配器用自己的默认）。
 */
export function pickReasoningEffort(
  efforts: readonly ReasoningEffortInfo[] | undefined,
): string | undefined {
  if (!efforts || efforts.length === 0) return undefined;

  for (const candidate of OFF_EFFORT_IDS) {
    const hit = efforts.find((effort) => effort.id.toLowerCase() === candidate);
    if (hit) return hit.id;
  }

  // 适配器可能用别的词表示关闭（例如中文"关闭"、或 name 里写 no thinking）。
  const named = efforts.find((effort) => /^(off|none|disabled)\b|关闭|不思考|no[-\s]?think/i.test(effort.name ?? ''));
  if (named) return named.id;

  return efforts[0]?.id;
}

/** 解析该路由应使用的 effort（查询失败则退化为不指定）。 */
export async function resolveReasoningEffort(
  llm: LlmLike,
  route: JudgeRoute,
  options: { signal?: AbortSignal } = {},
): Promise<string | undefined> {
  if (typeof llm.resolveModelInfo !== 'function') return undefined;

  try {
    const info = options.signal
      ? await llm.resolveModelInfo(route.provider, route.model, options.signal)
      : await llm.resolveModelInfo(route.provider, route.model);
    return pickReasoningEffort(info.reasoning?.efforts);
  } catch {
    return undefined;
  }
}

/** 读取超时配置。 */
export function judgeTimeoutMs(): number {
  const raw = process.env.DSH_TEAM_ASPECT_JUDGE_TIMEOUT_MS;
  if (!raw) return DEFAULT_JUDGE_TIMEOUT_MS;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_JUDGE_TIMEOUT_MS;
}

/** 跑一次判定。任何异常都被收敛成状态，不向上抛。 */
export async function callJudge(options: {
  llm: LlmLike;
  route: JudgeRoute;
  interceptor: JudgeInterceptor;
  snapshot: JudgeInputSnapshot;
  timeoutMs?: number;
  /** 触发工具或目标范围里有自然语言描述，需要判定器先判「是否适用」。 */
  deferred?: boolean;
  deferredReason?: 'tools' | 'targets' | 'both';
}): Promise<JudgeCallResult> {
  const { llm, route, interceptor, snapshot } = options;
  const timeoutMs = options.timeoutMs ?? judgeTimeoutMs();
  const prompt = buildJudgePrompt(interceptor, snapshot, {
    ...(options.deferred ? { deferred: true } : {}),
    ...(options.deferredReason ? { deferredReason: options.deferredReason } : {}),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  let raw = '';
  let reasoningEffort: string | undefined;

  try {
    reasoningEffort = await resolveReasoningEffort(llm, route, { signal: controller.signal });

    const stream = llm.stream({
      provider: route.provider,
      model: route.model,
      ...(reasoningEffort ? { reasoningEffort } : {}),
      maxTokens: JUDGE_MAX_TOKENS,
      temperature: 0,
      system: prompt.system,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt.user }] }],
      signal: controller.signal,
    });

    for await (const chunk of stream) {
      // 适配层不保证立刻响应 abort，这里自己断开，避免超时后继续等。
      if (controller.signal.aborted) break;
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') raw += chunk.text;
      if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind && chunk.reason.kind !== 'stop') {
        const kind = chunk.reason.kind;
        if (kind !== 'tool-calls') {
          return {
            status: controller.signal.aborted ? 'timeout' : 'error',
            raw,
            elapsedMs: Date.now() - startedAt,
            error: `finish:${kind}`,
            ...(reasoningEffort ? { reasoningEffort } : {}),
          };
        }
      }
    }
  } catch (error) {
    const elapsedMs = Date.now() - startedAt;
    if (controller.signal.aborted) return { status: 'timeout', raw, elapsedMs, error: 'timeout' };
    return { status: 'error', raw, elapsedMs, error: String(error) };
  } finally {
    clearTimeout(timer);
  }

  const elapsedMs = Date.now() - startedAt;
  if (controller.signal.aborted) return { status: 'timeout', raw, elapsedMs, error: 'timeout' };

  const verdict = parseJudgeOutput(raw, interceptor.id);
  if (!verdict) return { status: 'parse-error', raw, elapsedMs, error: '输出不是合规 JSON' };

  return {
    status: 'ok',
    verdict,
    raw,
    elapsedMs,
    ...(reasoningEffort ? { reasoningEffort } : {}),
  };
}
