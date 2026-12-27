// dsh-team-aspect 宿主端（host）入口。
//
// 本文件只做装配：声明插件名、依赖的 cordis 服务，把各模块接到 ctx 上。
// 具体能力分散在 src/ 下各目录：
//   reviewers/  审查员的数据模型、匹配规则、持久化
//   api/        浏览器端读写审查员的 HTTP 接口
//   context/    判定输入采集（本轮用户输入、thinking、回复、已发生调用、agent 身份）
//   judge/      LLM 判定（提示词装配、调用、输出解析、超时）
//   audit/      上下文快照与判定记录落盘
//   client/     浏览器端（左侧栏「审查」页）

import { registerReviewerRoutes } from './api/reviewers.ts';
import type { WebServerLike } from './api/reviewers.ts';
import { appendJudgeRecord, toJudgeRecord } from './audit/judge-log.ts';
import { appendSnapshot } from './audit/snapshot-log.ts';
import { LOG_PREFIX, PLUGIN_NAME } from './constants.ts';
import { collectSnapshot } from './context/collect.ts';
import type { AgentLike } from './context/collect.ts';
import { stashPreStep } from './context/store.ts';
import { callJudge } from './judge/call.ts';
import type { JudgeRoute, LlmLike } from './judge/call.ts';
import { formatDenyReason } from './judge/prompt.ts';
import { activeReviewers } from './reviewers/model.ts';
import type { AgentIdentity, ReviewerMatch } from './reviewers/model.ts';
import { listGroups, listReviewers, readSessionSelection } from './reviewers/store.ts';

export const name = PLUGIN_NAME;

/** 需要 tools / llm / webServer 服务就绪后再装监听器与接口。 */
export const inject = ['tools', 'llm', 'webServer'];

/** `agent/pre-step` 的 payload（只声明用到的字段）。 */
interface PreStepPayload {
  agent?: object;
  turn: number;
  step: number;
  messages?: readonly unknown[];
}

/** 工具调用（DSH 传入的 exec 的最小子集）。 */
interface ToolCall {
  name: string;
  arguments?: unknown;
  callId?: string;
  agent?: unknown;
}

type PreToolDecision = { kind: 'deny'; reason: string } | { kind: 'allow' } | { kind: 'ask'; reason?: string } | { kind: 'cancel' };

/** 本插件用到的 cordis 能力（只声明用到的部分）。 */
export interface HostContext {
  logger: {
    info(message: string): void;
    warn(message: string): void;
  };
  llm: LlmLike;
  webServer: WebServerLike;
  /** 绑定到插件生命周期的副作用；返回的清理函数在卸载/重载时执行。 */
  effect(fn: () => (() => void) | void, label?: string): void;
  on<A extends unknown[]>(
    event: string,
    listener: (...args: A) => unknown,
    options?: { prepend?: boolean } | undefined,
  ): () => void;
}

export function apply(ctx: HostContext): void {
  // 浏览器端读写审查员配置。挂在 effect 上，插件卸载/重载时自动撤掉路由，
  // 否则重新装载会撞 `webserver: duplicate exact route`。
  // 万一路由已被占用（例如旧版本泄漏的注册还在），只告警，不让整个插件激活失败。
  ctx.effect(() => {
    try {
      return registerReviewerRoutes(ctx.webServer);
    } catch (error) {
      ctx.logger.warn(`${LOG_PREFIX} reviewer routes not registered: ${String(error)}`);
      return () => {};
    }
  }, 'dsh-team-aspect: reviewer routes');

  // 暂存本轮用户输入：pre-step 早于 user/message 落盘，闸门里读日志会读不到。
  ctx.on('agent/pre-step', async (payload: PreStepPayload, next: () => Promise<unknown>) => {
    if (payload.agent) stashPreStep(payload.agent, payload);
    return next();
  });

  // 闸门：命中某个审查员才进入判定，未命中零开销放行。
  ctx.on(
    'tools/pre-execute',
    async (exec: ToolCall, next: () => Promise<PreToolDecision>) => {
      const agent = exec.agent as AgentLike | undefined;

      let matched: ReviewerMatch[] = [];
      try {
        const identity = await resolveIdentity(agent);
        // 会话级选择：没有记录时按全局启用状态全部生效。
        const sessionId = typeof agent?.session?.header?.id === 'string' ? agent.session.header.id : '';
        const selection = sessionId ? await readSessionSelection(sessionId) : undefined;
        matched = activeReviewers(
          await listReviewers(),
          exec,
          identity,
          await listGroups(),
          selection,
        );
      } catch (error) {
        ctx.logger.warn(`${LOG_PREFIX} reviewers load failed: ${String(error)}`);
      }
      if (matched.length === 0) return next();

      const decision = await review(ctx, exec, agent, matched);
      return decision ?? next();
    },
    { prepend: true },
  );

  ctx.logger.info(`${LOG_PREFIX} host applied (reviewers + judge)`);
}

/**
 * 解析发起调用的 agent 身份。
 * 名字只在子 agent 上读一次会话日志（`subagent/descriptor` 的 label），
 * 主 agent 不需要。
 */
async function resolveIdentity(agent: AgentLike | undefined): Promise<AgentIdentity> {
  const header = agent?.session?.header;
  const kind = header?.origin === 'subagent' ? 'subagent' : 'root';
  const id = typeof agent?.id === 'string' ? agent.id : String(agent?.id ?? '');
  const parentSession = typeof header?.parentSession === 'string' ? header.parentSession : undefined;

  if (kind !== 'subagent') {
    return { kind, id, ...(parentSession ? { parentSession } : {}) };
  }

  const label = await readSubagentLabel(agent);
  return { kind, id, ...(parentSession ? { parentSession } : {}), ...(label ? { label } : {}) };
}

/** 读子会话日志里的 `subagent/descriptor.label`。 */
async function readSubagentLabel(agent: AgentLike | undefined): Promise<string | undefined> {
  const session = agent?.session;
  if (!session?.readEvents) return undefined;
  try {
    const events = await session.readEvents();
    for (const event of events) {
      if (event.type !== 'subagent/descriptor') continue;
      const data = event.data as { label?: unknown } | undefined;
      if (typeof data?.label === 'string' && data.label.trim()) return data.label.trim();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * 对一次命中审查员的调用做判定。返回 deny 决策，或 undefined 表示放行。
 * 任何失败（无上下文、无路由、超时、解析失败）都放行并记录。
 *
 * 说明：多条审查员同时命中时，当前只用第一条去判定，拒绝理由里仍列出全部命中项。
 * 合并成一次请求（需求 4.3 / Q16）在 Step 6 完成。
 */
async function review(
  ctx: HostContext,
  exec: ToolCall,
  agent: AgentLike | undefined,
  matched: ReviewerMatch[],
): Promise<PreToolDecision | undefined> {
  const primary = matched[0];
  if (!primary) return undefined;
  const reviewer = primary.reviewer;

  let snapshot;
  try {
    snapshot = await collectSnapshot(agent, exec);
  } catch (error) {
    ctx.logger.warn(`${LOG_PREFIX} collect failed: ${String(error)}`);
    return undefined;
  }
  if (!snapshot) {
    ctx.logger.warn(`${LOG_PREFIX} matched "${reviewer.name}" but no session context; allowed`);
    return undefined;
  }

  try {
    await appendSnapshot(snapshot);
  } catch (error) {
    ctx.logger.warn(`${LOG_PREFIX} snapshot write failed: ${String(error)}`);
  }

  const route = resolveRoute(agent);
  if (!route) {
    ctx.logger.warn(`${LOG_PREFIX} no route; judge skipped, allowed`);
    return undefined;
  }

  const result = await callJudge({
    llm: ctx.llm,
    route,
    interceptor: reviewer,
    snapshot,
    ...(primary.deferred ? { deferred: true } : {}),
  });

  try {
    const record = toJudgeRecord({
      sessionId: snapshot.sessionId,
      agentId: snapshot.agentId,
      agentKind: snapshot.agentKind,
      ...(snapshot.turn !== undefined ? { turn: snapshot.turn } : {}),
      ...(snapshot.step !== undefined ? { step: snapshot.step } : {}),
      interceptor: reviewer,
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

  ctx.logger.warn(`${LOG_PREFIX} denied ${exec.name} by "${reviewer.name}" (${result.elapsedMs}ms)`);
  return {
    kind: 'deny',
    reason: formatDenyReason(
      matched.map((entry) => entry.reviewer),
      result.verdict,
    ),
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
