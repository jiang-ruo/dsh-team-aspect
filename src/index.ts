// dsh-team-aspect 宿主端（host）入口。
//
// 本文件只做装配：声明插件名、依赖的 cordis 服务，把各模块接到 ctx 上。
// 具体能力分散在 src/ 下各目录，避免入口膨胀：
//   interceptors/  拦截器与套的数据模型、持久化、触发条件匹配、目标匹配
//   context/       判定输入采集（本轮用户输入、thinking、回复、已发生调用）
//   judge/         LLM 判定（提示词装配、调用、输出解析、超时）
//   audit/         上下文快照与判定记录落盘
//   gate.ts        闸门决策（当前是 Step 2 的临时测试规则）
//   client/        浏览器端（Step 8 起填充）
//
// Step 4 状态：触发 → 采集 → LLM 判定 → deny/放行。拦截器仍是临时测试规则。

import { appendJudgeRecord, toJudgeRecord } from './audit/judge-log.ts';
import { appendSnapshot } from './audit/snapshot-log.ts';
import { LOG_PREFIX, PLUGIN_NAME } from './constants.ts';
import { collectSnapshot } from './context/collect.ts';
import type { AgentLike } from './context/collect.ts';
import { stashPreStep } from './context/store.ts';
import { STEP2_INTERCEPTOR, evaluateStep2Rule } from './gate.ts';
import type { PreToolDecision, ToolCall } from './gate.ts';
import { callJudge } from './judge/call.ts';
import type { JudgeRoute, LlmLike } from './judge/call.ts';
import { formatDenyReason } from './judge/prompt.ts';

export const name = PLUGIN_NAME;

/** 需要 tools 与 llm 服务就绪后再装监听器。 */
export const inject = ['tools', 'llm'];

/** `agent/pre-step` 的 payload（只声明用到的字段）。 */
interface PreStepPayload {
  agent?: object;
  turn: number;
  step: number;
  messages?: readonly unknown[];
}

/** 本插件用到的 cordis 能力（只声明用到的部分）。 */
export interface HostContext {
  logger: {
    info(message: string): void;
    warn(message: string): void;
  };
  llm: LlmLike;
  on<A extends unknown[]>(
    event: string,
    listener: (...args: A) => unknown,
    options?: { prepend?: boolean } | undefined,
  ): () => void;
}

export function apply(ctx: HostContext): void {
  // 1) 暂存本轮用户输入：pre-step 早于 user/message 落盘，闸门里读日志会读不到。
  ctx.on('agent/pre-step', async (payload: PreStepPayload, next: () => Promise<unknown>) => {
    if (payload.agent) stashPreStep(payload.agent, payload);
    return next();
  });

  // 2) 触发 → 采集 → 判定。prepend 保证先于其它监听器执行。
  ctx.on(
    'tools/pre-execute',
    async (exec: ToolCall, next: () => Promise<PreToolDecision>) => {
      const trigger = evaluateStep2Rule(exec);
      if (!trigger) return next();

      const decision = await review(ctx, exec);
      if (decision) return decision;
      return next();
    },
    { prepend: true },
  );

  ctx.logger.info(`${LOG_PREFIX} host applied (step 4 llm judge)`);
}

/**
 * 对一次被触发的调用做审查。返回 deny 决策，或 undefined 表示放行。
 * 任何失败（无上下文、无路由、超时、解析失败）都放行并记录，绝不影响执行。
 */
async function review(ctx: HostContext, exec: ToolCall): Promise<PreToolDecision | undefined> {
  const agent = exec.agent as AgentLike | undefined;

  let snapshot;
  try {
    snapshot = await collectSnapshot(agent, exec);
  } catch (error) {
    ctx.logger.warn(`${LOG_PREFIX} collect failed: ${String(error)}`);
    return undefined;
  }
  if (!snapshot) {
    ctx.logger.warn(`${LOG_PREFIX} trigger hit but no session context; allowed`);
    return undefined;
  }

  if (snapshot.cwd) {
    try {
      await appendSnapshot(snapshot);
    } catch (error) {
      ctx.logger.warn(`${LOG_PREFIX} snapshot write failed: ${String(error)}`);
    }
  }

  const route = resolveRoute(agent);
  if (!route) {
    ctx.logger.warn(`${LOG_PREFIX} no route; judge skipped, allowed`);
    return undefined;
  }

  const result = await callJudge({
    llm: ctx.llm,
    route,
    interceptor: STEP2_INTERCEPTOR,
    snapshot,
  });

  try {
    const record = toJudgeRecord({
      sessionId: snapshot.sessionId,
      agentId: snapshot.agentId,
      agentKind: snapshot.agentKind,
      ...(snapshot.turn !== undefined ? { turn: snapshot.turn } : {}),
      ...(snapshot.step !== undefined ? { step: snapshot.step } : {}),
      interceptor: STEP2_INTERCEPTOR,
      call: snapshot.call,
      route,
      result,
    });
    await appendJudgeRecord(snapshot.cwd, snapshot.sessionId, record);
  } catch (error) {
    ctx.logger.warn(`${LOG_PREFIX} judge log write failed: ${String(error)}`);
  }

  if (result.status !== 'ok' || !result.verdict) {
    ctx.logger.warn(`${LOG_PREFIX} judge ${result.status} (${result.elapsedMs}ms); allowed`);
    return undefined;
  }

  if (result.verdict.verdict !== 'deny') return undefined;

  ctx.logger.warn(`${LOG_PREFIX} denied ${exec.name} by judge (${result.elapsedMs}ms)`);
  return {
    kind: 'deny',
    reason: formatDenyReason([STEP2_INTERCEPTOR], result.verdict),
  };
}

/** 从会话的请求头取当前路由；没有则返回 undefined（判定器与主会话同路由）。 */
function resolveRoute(agent: AgentLike | undefined): JudgeRoute | undefined {
  const config = agent?.session?.requestHeader?.()?.config;
  const provider = typeof config?.provider === 'string' ? config.provider : '';
  const model = typeof config?.model === 'string' ? config.model : '';
  if (!provider || !model) return undefined;
  return { provider, model };
}
