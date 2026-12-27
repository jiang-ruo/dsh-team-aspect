// 模型调用的公共层：路由、思考档、超时、流式收尾。
//
// 阶段一（生成工具清单 / 判成员纳入）与阶段二（判定）都走这里，
// 避免两套流处理逻辑。只管「发一次请求、拿回纯文本」，不理解审查语义。

/** 默认超时（毫秒）。需求 §4.4：默认 5000ms，可配入口随配置文件一起实现。 */
export const JUDGE_TIMEOUT_MS = 5000;

/** 输出上限 token。 */
export const MAX_TOKENS = 512;

/** "关闭思考"档的候选标识（不同适配器叫法不同）。 */
const OFF_EFFORT_IDS = ['off', 'none', 'disabled', 'no-think', 'nothink', 'off-think'] as const;

/** 模型路由（与当前会话同一路由）。 */
export interface Route {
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

/** 一次补全的结果。 */
export interface CompletionResult {
  status: 'ok' | 'timeout' | 'error';
  raw: string;
  elapsedMs: number;
  error?: string;
  reasoningEffort?: string;
}

/**
 * 从可用档位里挑一个：优先"关闭思考"档，其次最低档（efforts 由适配器从低到高），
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
  const named = efforts.find((effort) => /^(off|none|disabled)\b|关闭|不思考|no[-\s]?think/i.test(effort.name ?? ''));
  if (named) return named.id;

  return efforts[0]?.id;
}

/** 解析该路由应使用的 effort（查询失败则退化为不指定）。 */
export async function resolveReasoningEffort(
  llm: LlmLike,
  route: Route,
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

/** 跑一次「只要文本」的调用：同路由、尽量关思考、独立上下文、带超时。 */
export async function runCompletion(options: {
  llm: LlmLike;
  route: Route;
  system: string;
  user: string;
  timeoutMs?: number;
  maxTokens?: number;
}): Promise<CompletionResult> {
  const { llm, route, system, user } = options;
  const timeoutMs = options.timeoutMs ?? JUDGE_TIMEOUT_MS;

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
      maxTokens: options.maxTokens ?? MAX_TOKENS,
      temperature: 0,
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
      signal: controller.signal,
    });

    for await (const chunk of stream) {
      if (controller.signal.aborted) break;
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') raw += chunk.text;
      if (chunk.type === 'finish' && chunk.reason?.kind && chunk.reason.kind !== 'stop') {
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
  return { status: 'ok', raw, elapsedMs, ...(reasoningEffort ? { reasoningEffort } : {}) };
}

/** 从模型输出里抠出第一个 JSON 对象；失败返回 undefined。 */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}
