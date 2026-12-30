// dsh-team-aspect 宿主端（host）入口。
//
// 审查分两阶段（需求 §4A）：
//   阶段一（prepare.ts）：会话内首次需要时，为每位审查员生成「要审哪些工具」的清单，
//                        并把提示词型目标的成员纳入结论缓存进会话状态。
//   阶段二（judge/stage-two.ts）：每次工具调用，先同步筛（会话生效 ∧ 工具在清单 ∧ 目标命中），
//                        命中的审查员合并进一次请求判定，三态结论 → deny / allow / ask+复审。
//
// 本文件只做装配与编排：装配事件、串起两阶段、把结论变成工具层决策、落盘。

import { randomUUID } from 'node:crypto';

import { registerRecordsRoute } from './api/records.ts';
import { registerReviewerRoutes } from './api/reviewers.ts';
import type { WebServerLike } from './api/reviewers.ts';
import {
  appendJudgeRecord,
  appendStageOneRecord,
  appendToolCallRecord,
  toJudgeRecord,
  toToolCallRecord,
} from './audit/judge-log.ts';
import type { SessionMeta, ToolCallStage } from './audit/judge-log.ts';
import { LOG_PREFIX, PLUGIN_NAME } from './constants.ts';
import { knownRoute, noteRoute } from './context/route.ts';
import { knownTools, noteTools } from './context/tools-memory.ts';
import { isHumanMessage, textOfMessage } from './context/store.ts';
import {
  agentOf,
  beginTurn,
  claimToolsCapture,
  noteAgent,
  isTracked,
  materialOf,
  noteCall,
  noteReasoning,
  noteReply,
  noteResult,
  turnOf,
} from './context/turn.ts';
import { argumentsText } from './util/text.ts';
import type { AgentLike } from './types/agent.ts';
import { readStash, stashPreStep } from './context/store.ts';
import type { LlmLike, Route } from './judge/llm.ts';
import { beginCall, callKey, forgetAsk, markDenied, rememberAsk } from './judge/pending.ts';
import type { AskState } from './judge/pending.ts';
import { formatBlock, mergeReview, runReview } from './judge/stage-two.ts';
import type { ReviewMode, ReviewSubject } from './judge/stage-two.ts';
import type { ToolCatalogEntry } from './judge/stage-one.ts';
import { prepareReviewers, viewsFromState } from './prepare.ts';
import { currentEpoch } from './state-epoch.ts';
import { mergeToolCatalog } from './reviewers/tool-catalog.ts';
import { activeReviewers, isReviewerActive, isSelectedInSession } from './reviewers/model.ts';
import type { AgentIdentity, Reviewer, ReviewerMatch } from './reviewers/model.ts';
import {
  listGroups,
  listReviewers,
  readSessionSelection,
  readSessionState,
  writeSessionState,
} from './reviewers/store.ts';

export const name = PLUGIN_NAME;

/** 需要 tools / llm / webServer 服务就绪后再装监听器与接口。 */
export const inject = ['tools', 'llm', 'webServer'];

/** 模型流块（只声明旁听用到的字段）。 */
interface StreamChunkLike {
  type: string;
  text?: string;
}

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

type PreToolDecision =
  | { kind: 'deny'; reason: string }
  | { kind: 'allow' }
  | { kind: 'ask'; reason?: string }
  | { kind: 'cancel' };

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

/** 本进程内：每个会话的阶段一为哪一轮、哪个配置版本准备过。 */
const preparedTurns = new Map<string, { turn: number; epoch: number }>();

export function apply(ctx: HostContext): void {
  // 本次装载的标识：换装载视为「会话下次激活」，失败的阶段一准备可重试一次。
  const bootId = randomUUID();
  // 浏览器端读写配置。挂在 effect 上，插件卸载/重载时自动撤掉路由，
  // 否则重新装载会撞 `webserver: duplicate exact route`。
  ctx.effect(() => {
    const offs: (() => void)[] = [];
    try {
      offs.push(registerReviewerRoutes(ctx.webServer));
    } catch (error) {
      ctx.logger.warn(`${LOG_PREFIX} reviewer routes not registered: ${String(error)}`);
    }
    try {
      offs.push(registerRecordsRoute(ctx.webServer));
    } catch (error) {
      ctx.logger.warn(`${LOG_PREFIX} records route not registered: ${String(error)}`);
    }
    return () => {
      for (const off of offs) off();
    };
  }, 'dsh-team-aspect: reviewer routes');

  // 暂存本轮用户输入：pre-step 早于 user/message 落盘，闸门里读日志会读不到。
  ctx.on('agent/pre-step', async (payload: PreStepPayload, next: () => Promise<unknown>) => {
    if (payload.agent) stashPreStep(payload.agent, payload);

    // 本轮材料进内存缓冲（不读日志）：用户这一轮说了什么。
    try {
      const agent = payload.agent as AgentLike | undefined;
      const sessionId = agent?.session.header.id ?? '';
      if (sessionId) {
        noteAgent(sessionId, agent as object);
        const userTexts = (payload.messages ?? [])
          .filter(isHumanMessage)
          .map(textOfMessage)
          .filter((value) => value.length > 0);
        beginTurn(sessionId, payload.turn, userTexts);
      }
    } catch (error) {
      ctx.logger.warn(`${LOG_PREFIX} turn buffer init failed: ${String(error)}`);
    }

    return next();
  });

  // 闸门。
  ctx.on(
    'tools/pre-execute',
    async (exec: ToolCall, next: () => Promise<PreToolDecision>) => {
      const agent = exec.agent as AgentLike | undefined;
      const sessionId = agent?.session.header.id ?? '';
      const agentId = typeof agent?.id === 'string' ? agent.id : String(agent?.id ?? '');
      const stash = readStash(agent as object | undefined);

      // 「同一次调用」的判定键（需求 §4A.4）：发起者 + 工具 + 规范化参数 + 同一轮。
      const key = callKey({
        agentId,
        tool: exec.name,
        argumentsText: argumentsText(exec.arguments),
        turn: stash?.turn,
      });
      // 每次调用都更新「紧邻的上一次调用」；纯内存，无 IO。
      const begin = sessionId ? beginCall(sessionId, key) : { adjacent: false, dead: false };

      let decision: PreToolDecision | undefined;
      // 闸门停在哪一步：用于解释「这次调用为什么没被审查」。
      const trace: GateTrace = { stage: 'error', reviewed: false, reviewers: [] };
      try {
        decision = await gate(ctx, exec, agent, sessionId, key, begin, stash?.turn, bootId, trace);
      } catch (error) {
        trace.stage = 'error';
        ctx.logger.warn(`${LOG_PREFIX} gate failed: ${String(error)}`);
      }

      // 兜底记录：不论有没有命中审查员、有没有真的跑判定，每次调用都写一条。
      if (sessionId) {
        try {
          const session = sessionMetaOf(agent);
          await appendToolCallRecord(
            sessionId,
            toToolCallRecord({
              sessionId,
              ...(session ? { session } : {}),
              agentId,
              agentKind: agentKindOf(agent?.session.header.origin),
              ...(stash?.turn !== undefined ? { turn: stash.turn } : {}),
              ...(stash?.step !== undefined ? { step: stash.step } : {}),
              ...(exec.callId ? { callId: exec.callId } : {}),
              call: { name: exec.name, arguments: argumentsText(exec.arguments) },
              reviewed: trace.reviewed,
              reviewers: trace.reviewers,
              stage: trace.stage,
              decision: decision ? 'deny' : 'allow',
            }),
          );
        } catch (error) {
          ctx.logger.warn(`${LOG_PREFIX} tool-call log write failed: ${String(error)}`);
        }
      }

      return decision ?? next();
    },
    { prepend: true },
  );

  // 旁听本轮模型流：累积思考与可见回复（只记跟踪中的会话；判定器自己的调用不带 sessionId）。
  ctx.on(
    'llm/stream',
    (
      options: { sessionId?: unknown; provider?: unknown; model?: unknown; tools?: unknown },
      next: () => AsyncIterable<StreamChunkLike>,
    ) => {
    const sessionId = typeof options?.sessionId === 'string' ? options.sessionId : '';
    // 顺路记下这个会话实际用的路由：pre-step 早于请求头落地时用它兜底。
    if (sessionId) {
      noteRoute(sessionId, options.provider, options.model);
      // 每轮只采一次工具集：用户请求后那次模型请求才算「本轮开始」，
      // 同一轮里后续的 AI 步骤不再重复采集、也不再重新准备。
      if (isTracked(sessionId) && claimToolsCapture(sessionId)) {
        const toolCount = noteTools(sessionId, options.tools);
        // 激活阶段一：不阻塞模型流，结果给闸门等着用。
        schedulePrepare(ctx, sessionId, bootId, toolCount);
      }
    }

    const upstream = next();
    if (!sessionId || !isTracked(sessionId)) return upstream;

    return (async function* tee() {
      for await (const chunk of upstream) {
        if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') noteReasoning(sessionId, chunk.text);
        else if (chunk.type === 'text-delta' && typeof chunk.text === 'string') noteReply(sessionId, chunk.text);
        yield chunk;
      }
    })();
    },
  );

  // 工具结果：回填到本轮调用记录。
  ctx.on('tools/result', (exec: ToolCall, result: { isError?: unknown } | undefined) => {
    const agent = exec.agent as AgentLike | undefined;
    const sessionId = typeof agent?.session?.header?.id === 'string' ? agent.session.header.id : '';
    if (!sessionId || !exec.callId) return;
    noteResult(sessionId, exec.callId, result?.isError === true ? 'error' : 'ok');
  });

  ctx.logger.info(`${LOG_PREFIX} host applied (two-stage review)`);
}

/** 闸门执行轨迹：写兜底记录时用来说明这次调用停在哪一步。 */
interface GateTrace {
  stage: ToolCallStage;
  /** 是否真的跑了判定请求。 */
  reviewed: boolean;
  /** 参与判定的审查员 id。 */
  reviewers: string[];
}

/** 闸门主体：阶段一准备 → 同步筛选 → 阶段二判定。返回 undefined 表示放行。 */
async function gate(
  ctx: HostContext,
  exec: ToolCall,
  agent: AgentLike | undefined,
  sessionId: string,
  key: string,
  begin: { adjacent: boolean; ask?: AskState; dead: boolean },
  turn: number | undefined,
  bootId: string,
  trace: GateTrace,
): Promise<PreToolDecision | undefined> {
  const identity = await resolveIdentity(agent);
  const selection = sessionId ? await readSessionSelection(sessionId) : undefined;
  const groups = await listGroups();
  const reviewers = await listReviewers();

  // 谁可能参与：会话生效的审查员。
  const candidates = reviewers.filter((reviewer) =>
    selection ? isSelectedInSession(reviewer, selection, groups) : isReviewerActive(reviewer, groups),
  );
  if (candidates.length === 0) {
    trace.stage = 'no-candidates';
    return undefined;
  }

  const route = resolveRoute(agent);
  if (!route) {
    trace.stage = 'no-route';
    ctx.logger.warn(`${LOG_PREFIX} no route; review skipped, allowed`);
    return undefined;
  }

  // ---- 阶段一：等待 ----
  // 准备只由「用户请求后的第一次模型请求」激活；闸门这里仅等它完成，
  // 不自己发起（否则又变成「用到才准备」，与设计相悖）。
  if (sessionId) {
    const pending = pendingPrepares.get(sessionId);
    if (pending) await pending;
  }

  // ---- 阶段二：同步筛选（只读会话状态，不调模型）----
  const state = sessionId ? await readSessionState(sessionId) : { reviewers: {}, members: {} };
  const views = viewsFromState(state, reviewers);
  const matched: ReviewerMatch[] = activeReviewers(reviewers, exec, identity, groups, selection, views);
  const matchedIds = matched.map((entry) => entry.reviewer.id);
  if (matched.length === 0) {
    trace.stage = 'no-match';
    return undefined;
  }

  // 同一次调用已被判死：不再调模型、不再给解释机会。
  if (begin.dead) {
    trace.stage = 'dead';
    trace.reviewers = matchedIds;
    ctx.logger.warn(`${LOG_PREFIX} denied ${exec.name} (re-review already used)`);
    return { kind: 'deny', reason: deadReason(begin.ask?.names ?? []) };
  }

  trace.stage = 'judged';
  trace.reviewed = true;
  trace.reviewers = matchedIds;

  const stash = readStash(agent as object | undefined);
  return review(ctx, exec, agent, matched, {
    sessionId,
    key,
    route,
    identity: { id: identity.id, kind: identity.kind },
    ...(stash?.turn !== undefined ? { turn: stash.turn } : {}),
    ...(stash?.step !== undefined ? { step: stash.step } : {}),
    ...(begin.ask ? { ask: begin.ask } : {}),
  });
}

/** 每个会话正在进行的阶段一准备；闸门会 await 它，但不会自己发起。 */
const pendingPrepares = new Map<string, Promise<void>>();

/**
 * 用户请求后的第一次模型请求里调用：工具集已到手 → 激活阶段一。
 * 不阻塞模型流；闸门在需要时会等这个 Promise。
 */
function schedulePrepare(ctx: HostContext, sessionId: string, bootId: string, toolCount: number): void {
  if (toolCount <= 0) return;
  if (pendingPrepares.has(sessionId)) return; // 本轮已在准备

  const agent = agentOf(sessionId) as AgentLike | undefined;
  const task = (async () => {
    try {
      await prepareForTurn(ctx, sessionId, agent, turnOf(sessionId), bootId);
    } catch (error) {
      ctx.logger.warn(`${LOG_PREFIX} stage-one prepare failed: ${String(error)}`);
    } finally {
      pendingPrepares.delete(sessionId);
    }
  })();

  pendingPrepares.set(sessionId, task);
}

/**
 * 阶段一的主实现：为「本会话本轮」准备一次。
 * 触发点只有一个：用户请求后的第一次模型请求（见 schedulePrepare）。
 */
async function prepareForTurn(
  ctx: HostContext,
  sessionId: string,
  agent: AgentLike | undefined,
  turn: number | undefined,
  bootId: string,
): Promise<void> {
  const wanted = turn ?? 0;
  const epoch = currentEpoch();
  const previous = preparedTurns.get(sessionId);
  if (previous && previous.turn === wanted && previous.epoch === epoch) return;

  const identity = await resolveIdentity(agent);
  const selection = await readSessionSelection(sessionId);
  const groups = await listGroups();
  const reviewers = await listReviewers();
  const candidates = reviewers.filter((reviewer) =>
    selection ? isSelectedInSession(reviewer, selection, groups) : isReviewerActive(reviewer, groups),
  );

  // 没有候选：本轮确实无事可做，标记掉，别每次调用都重读配置。
  if (candidates.length === 0) {
    preparedTurns.set(sessionId, { turn: wanted, epoch });
    return;
  }

  const route = resolveRoute(agent);
  if (!route) {
    return; // 没有路由就先不标记，等下一次拿到路由再准备。
  }

  // 工具目录全局、只增不减：顺手并入当前工具，新审查员就有一份全量清单可用。
  // 工具集只能来自「本会话模型请求里实际带的 tools」。
  // 本轮还没观察到（例如全新会话的第一轮）就什么都不做：下一轮请求发生过自然会有。
  const observed = knownTools(sessionId);
  if (observed.length === 0) {
    return;
  }
  const catalogState = await mergeToolCatalog(sessionId, observed);
  const catalog = catalogState.entries;
  const prepared = await prepareReviewers({
    llm: ctx.llm,
    route,
    reviewers: candidates,
    catalog,
    generation: catalogState.generation,
    state: await readSessionState(sessionId),
    turn: wanted,
    bootId,
    identity,
  });

  if (prepared.changed) {
    try {
      await writeSessionState(sessionId, prepared.state);
    } catch (error) {
      ctx.logger.warn(`${LOG_PREFIX} session state write failed: ${String(error)}`);
    }
    for (const event of prepared.events) {
      try {
        await appendStageOneRecord(sessionId, { ...event });
      } catch (error) {
        ctx.logger.warn(`${LOG_PREFIX} stage-one log failed: ${String(error)}`);
      }
    }
  }

  preparedTurns.set(sessionId, { turn: wanted, epoch });
}

/** 复核已经用完时的拒绝文案。 */
function deadReason(names: readonly string[]): string {
  const who = names.length > 0 ? `—— ${names.join('、')}` : '';
  return (
    `被审计拦截：该审查员由用户显式授权启用${who}。\n` +
    '这次调用已经复审过，解释未被采信；同一调用不再给解释机会。'
  );
}

/**
 * 会话来源 → 审查身份。
 * 主会话必须确定判对：DSH 里普通会话不带 origin，只有这种才算主会话。
 * 其余一律按子会话处理（subagent / side / rewind / 将来新增的类别）——
 * 子会话宁可判断出错，也不能把非主会话误判成主会话。
 */
export function agentKindOf(origin: string | undefined): 'root' | 'subagent' {
  return origin === undefined ? 'root' : 'subagent';
}

/** 解析发起调用的 agent 身份（子 agent 才读一次显示名）。 */
async function resolveIdentity(agent: AgentLike | undefined): Promise<AgentIdentity> {
  const header = agent?.session.header;
  const kind = agentKindOf(header?.origin);
  const id = agent?.id ?? '';
  const parentSession = header?.parentSession;

  if (kind !== 'subagent') return { kind, id, ...(parentSession ? { parentSession } : {}) };

  const label = await readSubagentLabel(agent);
  return { kind, id, ...(parentSession ? { parentSession } : {}), ...(label ? { label } : {}) };
}

/**
 * 读子会话日志里的 `subagent/descriptor.label`。
 * 取最后一条：fork 出来的子会话会继承父级已记录事件（0.4.0-alpha.2 起），
 * 自己的 descriptor 追加在继承前缀之后，所以尾部那条才是本会话的。
 */
async function readSubagentLabel(agent: AgentLike | undefined): Promise<string | undefined> {
  if (!agent) return undefined;
  const session = agent.session;
  try {
    const events = await session.readEvents();
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index];
      if (!event || event.type !== 'subagent/descriptor') continue;
      const data = event.data as { label?: unknown } | undefined;
      if (typeof data?.label === 'string' && data.label.trim()) return data.label.trim();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** 从会话请求头取当前路由（判定器必须跟随会话路由）。 */
function resolveRoute(agent: AgentLike | undefined): Route | undefined {
  const config = agent?.session.requestHeader()?.config;
  if (config?.provider && config.model) return { provider: config.provider, model: config.model };

  // 新会话第一个请求之前没有请求头：用旁听记下的路由兜底。
  const sessionId = agent?.session.header.id;
  return sessionId ? knownRoute(sessionId) : undefined;
}

/** 把会话头的来源字段原样摘出来写进记录（缺失的字段不落盘）。 */
function sessionMetaOf(agent: AgentLike | undefined): SessionMeta | undefined {
  const header = agent?.session.header;
  if (!header?.id) return undefined;
  return {
    id: header.id,
    ...(header.origin ? { origin: header.origin } : {}),
    ...(header.parentSession ? { parentSession: header.parentSession } : {}),
    ...(header.delegationDepth !== undefined ? { delegationDepth: header.delegationDepth } : {}),
    ...(header.agentPreset ? { agentPreset: header.agentPreset } : {}),
    ...(header.isSeeded !== undefined ? { isSeeded: header.isSeeded } : {}),
    ...(header.cwd ? { cwd: header.cwd } : {}),
    ...(header.createdAt !== undefined ? { createdAt: header.createdAt } : {}),
  };
}

function toSubject(reviewer: Reviewer): ReviewSubject {
  // 判定只需这三样：是谁、意图是什么、什么算违反。
  return { id: reviewer.id, purpose: reviewer.purpose, criteria: reviewer.criteria };
}

/**
 * 阶段二：判定 + 三态 + 复审。
 * 返回拒绝决策，或 undefined 表示放行；任何失败都放行（需求 §4.4）。
 */
async function review(
  ctx: HostContext,
  exec: ToolCall,
  agent: AgentLike | undefined,
  matched: ReviewerMatch[],
  state: {
    sessionId: string;
    key: string;
    route: Route;
    identity: { id: string; kind: 'root' | 'subagent' };
    turn?: number;
    step?: number;
    ask?: AskState;
  },
): Promise<PreToolDecision | undefined> {
  const subjects = matched.map((entry) => toSubject(entry.reviewer));
  // 入参原样发，不截断。
  const call = { name: exec.name, arguments: argumentsText(exec.arguments) };

  const mode: ReviewMode = state.ask ? 'review' : 'first';
  // 材料来自内存缓冲（本轮用户输入 / 思考 / 已回复 / 已发生的调用），不读会话日志。
  // 判定看的是「这次调用之前」的调用，所以这里先取快照，等放行后再把本次记进去。
  const material = materialOf(state.sessionId);

  const result = await runReview({
    llm: ctx.llm,
    route: state.route,
    subjects,
    call,
    material,
    mode,
    ...(state.ask ? { previousAskNames: state.ask.names } : {}),
  });

  const merged =
    result.status === 'ok' && result.results ? mergeReview(subjects, result.results) : undefined;

  // 只要走过判定就记一条：结论是 allow 还是 deny / ask / 失败都记，
  // 并带上这次发的提示词与模型原始返回。写盘失败只 warn，不影响判定结果。
  try {
    const session = sessionMetaOf(agent);
    const record = toJudgeRecord({
      sessionId: state.sessionId,
      ...(session ? { session } : {}),
      agentId: state.identity.id,
      agentKind: state.identity.kind,
      ...(exec.callId ? { callId: exec.callId } : {}),
      ...(state.turn !== undefined ? { turn: state.turn } : {}),
      ...(state.step !== undefined ? { step: state.step } : {}),
      mode,
      subjects,
      call,
      route: state.route,
      result,
      ...(merged ? { merged } : {}),
    });
    await appendJudgeRecord(state.sessionId, record);
  } catch (error) {
    ctx.logger.warn(`${LOG_PREFIX} judge log write failed: ${String(error)}`);
  }

  if (!merged) {
    ctx.logger.warn(`${LOG_PREFIX} judge ${result.status} (${result.elapsedMs}ms); allowed`);
    return undefined;
  }

  if (merged.verdict === 'allow') {
    if (state.ask) forgetAsk(state.sessionId);
    if (exec.callId) {
      noteCall(state.sessionId, {
        callId: exec.callId,
        name: exec.name,
        arguments: call.arguments,
      });
    }
    return undefined;
  }

  if (merged.verdict === 'ask') {
    if (state.sessionId) {
      rememberAsk(
        state.sessionId,
        state.key,
        merged.blocking.map((item) => item.reviewerId),
      );
    }
    ctx.logger.warn(`${LOG_PREFIX} ask ${exec.name} (${result.elapsedMs}ms)`);
    return { kind: 'deny', reason: formatBlock(subjects, merged.blocking, 'ask') };
  }

  if (state.ask && state.sessionId) markDenied(state.sessionId, state.key);
  ctx.logger.warn(`${LOG_PREFIX} denied ${exec.name} by judge (${result.elapsedMs}ms)`);
  return { kind: 'deny', reason: formatBlock(subjects, merged.blocking, 'deny') };
}
