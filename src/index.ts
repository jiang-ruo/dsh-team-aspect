// dsh-team-aspect 宿主端（host）入口。
//
// 本文件只做装配：声明插件名、依赖的 cordis 服务，把各模块接到 ctx 上。
// 具体能力分散在 src/ 下各目录，避免入口膨胀：
//   interceptors/  拦截器与套的数据模型、持久化、触发条件匹配、目标匹配
//   context/       判定输入采集（本轮用户输入、thinking、回复、已发生调用）
//   judge/         LLM 判定（提示词装配、调用、输出解析、超时）
//   audit/         拦截记录与落盘
//   gate.ts        闸门决策（当前是 Step 2 的临时测试规则）
//   client/        浏览器端（Step 8 起填充）
//
// Step 3 状态：闸门 + 判定输入采集 + 落盘。仍不做判定。

import { appendSnapshot } from './audit/snapshot-log.ts';
import { LOG_PREFIX, PLUGIN_NAME } from './constants.ts';
import { collectSnapshot } from './context/collect.ts';
import type { AgentLike } from './context/collect.ts';
import { stashPreStep } from './context/store.ts';
import { evaluateStep2Rule } from './gate.ts';
import type { PreToolDecision, ToolCall } from './gate.ts';

export const name = PLUGIN_NAME;

/** 需要 tools 服务就绪后再装监听器。 */
export const inject = ['tools'];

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
  on<A extends unknown[]>(
    event: string,
    listener: (...args: A) => unknown,
    options?: { prepend?: boolean },
  ): () => void;
}

export function apply(ctx: HostContext): void {
  // 1) 暂存本轮用户输入：pre-step 早于 user/message 落盘，闸门里读日志会读不到。
  ctx.on('agent/pre-step', async (payload: PreStepPayload, next: () => Promise<unknown>) => {
    if (payload.agent) stashPreStep(payload.agent, payload);
    return next();
  });

  // 2) 闸门 + 判定输入采集。prepend 保证先于其它监听器执行。
  ctx.on(
    'tools/pre-execute',
    async (exec: ToolCall, next: () => Promise<PreToolDecision>) => {
      const decision = evaluateStep2Rule(exec);
      if (decision) {
        ctx.logger.warn(`${LOG_PREFIX} denied ${exec.name} (${exec.callId ?? 'no-call-id'})`);
        return decision;
      }
      await dumpSnapshot(ctx, exec);
      return next();
    },
    { prepend: true },
  );

  ctx.logger.info(`${LOG_PREFIX} host applied (step 3 context collection)`);
}

/** 采集并追加一条判定输入快照。任何失败都只记日志，绝不影响工具执行。 */
async function dumpSnapshot(ctx: HostContext, exec: ToolCall): Promise<void> {
  try {
    const snapshot = await collectSnapshot(exec.agent as AgentLike | undefined, exec);
    if (!snapshot) return;
    const target = await appendSnapshot(snapshot);
    ctx.logger.info(`${LOG_PREFIX} captured ${snapshot.call.name} -> ${target}`);
  } catch (error) {
    ctx.logger.warn(`${LOG_PREFIX} snapshot failed: ${String(error)}`);
  }
}
