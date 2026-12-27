// 阶段一：准备（需求 §4A.2 / §4A.6）。
//
// 惰性准备：每次工具调用进来先问「本会话是否已经准备好」，缺什么补什么。
// 重算/重试条件：
//   1. 没有记录；
//   2. 审查员被编辑（签名变化）；
//   3. 全局工具目录出现了新条目（目录只增不减，条目数变大即为新工具）；
//   4. 上次失败，且已「再走过十轮」（失败当次不重试，避免每步都烧一次请求）。
//
// 提示词型目标：成员第一次出现时判一次「纳不纳入」；失败按**不纳入**处理并标记，
// 后续按同一套重试条件再判。

import {
  generateToolList,
  hasPromptTarget,
  judgeMemberInclusion,
  reviewerSignature,
} from './judge/stage-one.ts';
import type { ToolCatalogEntry } from './judge/stage-one.ts';
import type { LlmLike, Route } from './judge/llm.ts';
import type { AgentIdentity, Reviewer } from './reviewers/model.ts';
import type { MemberVerdict, SessionState } from './reviewers/store.ts';

/** 失败后重试所需的最小轮次间隔（需求 §4A.6「该会话再走过十轮」）。 */
export const RETRY_AFTER_TURNS = 10;


/** 阶段一写进审计日志的事件（只给人看）。 */
export interface StageOneEvent {
  at: string;
  kind: 'tool-list' | 'member-verdict' | 'failure';
  reviewerId: string;
  reviewerName: string;
  tools?: string[];
  member?: { id: string; label?: string; include: boolean };
  error?: string;
  elapsedMs?: number;
  reason?: 'new' | 'reviewer-changed' | 'new-tools' | 'retry';
}

/** 准备结果。 */
export interface PrepareOutcome {
  /** reviewerId → 工具清单（只含准备成功的）。 */
  toolLists: Map<string, string[]>;
  /** reviewerId → 成员 id → 是否纳入（失败=不纳入）。 */
  memberVerdicts: Map<string, Record<string, boolean>>;
  events: StageOneEvent[];
  changed: boolean;
  state: SessionState;
}

/** 从会话状态直接拼出阶段二的筛选用料（不调模型、不读盘）。 */
export function viewsFromState(
  state: SessionState,
  reviewers: readonly Reviewer[],
): {
  toolLists: Map<string, string[]>;
  memberVerdicts: Map<string, Record<string, boolean>>;
} {
  const toolLists = new Map<string, string[]>();
  for (const reviewer of reviewers) {
    const prep = state.reviewers[reviewer.id];
    if (prep?.status === 'ok') toolLists.set(reviewer.id, prep.tools);
  }

  const memberVerdicts = new Map<string, Record<string, boolean>>();
  for (const [reviewerId, verdicts] of Object.entries(state.members)) {
    const view: Record<string, boolean> = {};
    for (const [memberId, verdict] of Object.entries(verdicts)) {
      // 只有「判成功且纳入」才算纳入；失败按不纳入。
      view[memberId] = verdict.status === 'ok' && verdict.include;
    }
    memberVerdicts.set(reviewerId, view);
  }

  return { toolLists, memberVerdicts };
}

function turnGapReached(previousTurn: number, currentTurn: number): boolean {
  if (currentTurn <= 0) return false;
  return currentTurn - previousTurn >= RETRY_AFTER_TURNS;
}

/**
 * 确保这些审查员在本会话里都已准备过。
 * 准备失败的审查员不参与判定（宁可不审，也不拿过期清单去审）。
 */
export async function prepareReviewers(options: {
  llm: LlmLike;
  route: Route;
  reviewers: readonly Reviewer[];
  /** 本会话工具目录（只增不减，含描述）。 */
  catalog: readonly ToolCatalogEntry[];
  /** 本会话目录的代数：出现新工具就 +1。缺省按 0。 */
  generation?: number;
  state: SessionState;
  /** 本次调用的轮次，用于「再过十轮」重试。 */
  turn?: number;
  /** 本次插件装载的标识：换装载＝「会话下次激活」，失败可重置重试。 */
  bootId: string;
  /** 本次调用的 agent：只有子 agent 才需要判「提示词型目标纳不纳入」。 */
  identity?: AgentIdentity;
  timeoutMs?: number;
  now?: () => number;
}): Promise<PrepareOutcome> {
  const now = options.now ?? Date.now;
  const turn = options.turn ?? 0;
  const generation = options.generation ?? 0;
  const toolNames = options.catalog.map((tool) => tool.name);
  const toolLists = new Map<string, string[]>();
  const events: StageOneEvent[] = [];
  let changed = false;

  const state: SessionState = {
    reviewers: { ...options.state.reviewers },
    members: { ...options.state.members },
  };

  // 本会话还没有任何工具集（请求还没发生过）：这一轮什么都不做。
  // 工具目录只增不减，下一轮一旦拿到工具集，条目数从 0 变大就会自然触发重算。
  if (options.catalog.length === 0) {
    return { toolLists, memberVerdicts: new Map(), events, changed: false, state };
  }

  for (const reviewer of options.reviewers) {
    const signature = reviewerSignature(reviewer);
    const previous = state.reviewers[reviewer.id];

    let reason: StageOneEvent['reason'];
    if (!previous) reason = 'new';
    else if (previous.reviewerSnapshot !== signature) reason = 'reviewer-changed';
    else if (previous.preparedGeneration !== generation) reason = 'new-tools';
    else if (
      previous.status === 'failed' &&
      (previous.bootId !== options.bootId || turnGapReached(previous.preparedTurn, turn))
    ) {
      // 失败：换一次装载（会话下次激活）或「再走过十轮」才重试。
      reason = 'retry';
    }

    if (!reason && previous && previous.status === 'ok') {
      toolLists.set(reviewer.id, previous.tools);
    } else if (reason && !reviewer.toolPrompt.trim()) {
      // 没填工具审查提示词＝所有工具都要审：直接用当前目录，不问模型。
      changed = true;
      const at = new Date(now()).toISOString();
      const tools = options.catalog.map((tool) => tool.name);
      state.reviewers[reviewer.id] = {
        reviewerSnapshot: signature,
        preparedGeneration: generation,
        preparedTurn: turn,
        bootId: options.bootId,
        tools,
        status: 'ok',
      };
      toolLists.set(reviewer.id, tools);
      events.push({
        at,
        reviewerId: reviewer.id,
        reviewerName: reviewer.name,
        kind: 'tool-list',
        tools,
        elapsedMs: 0,
        ...(reason ? { reason } : {}),
      });
    } else if (reason) {
      const result = await generateToolList({
        llm: options.llm,
        route: options.route,
        reviewer,
        tools: options.catalog,
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      });

      changed = true;
      const at = new Date(now()).toISOString();
      const base = { at, reviewerId: reviewer.id, reviewerName: reviewer.name, reason };

      if (result.status === 'ok' && result.tools.length > 0) {
        state.reviewers[reviewer.id] = {
          reviewerSnapshot: signature,
          preparedGeneration: generation,
          preparedTurn: turn,
          bootId: options.bootId,
          tools: result.tools,
          status: 'ok',
        };
        toolLists.set(reviewer.id, result.tools);
        events.push({ ...base, kind: 'tool-list', tools: result.tools, elapsedMs: result.elapsedMs });
      } else {
        const error = result.status === 'ok' ? '模型未挑出任何工具' : (result.error ?? result.status);
        state.reviewers[reviewer.id] = {
          reviewerSnapshot: signature,
          preparedGeneration: generation,
          preparedTurn: turn,
          bootId: options.bootId,
          tools: [],
          status: 'failed',
        };
        events.push({ ...base, kind: 'failure', error, elapsedMs: result.elapsedMs });
      }
    }

    // ---- 提示词型目标：成员纳入 ----
    // 提示词型目标对主会话也判：有些描述明确不审主会话，也得让模型说一次。
    if (!options.identity || !hasPromptTarget(reviewer)) continue;

    const verdicts: Record<string, MemberVerdict> = { ...(state.members[reviewer.id] ?? {}) };
    const existing = verdicts[options.identity.id];
    // 已经判成功 → 不重复判。
    if (existing && existing.status === 'ok') continue;
    // 判过但失败 → 只有「再走过十轮」才重试。
    if (
      existing &&
      existing.status === 'failed' &&
      existing.bootId === options.bootId &&
      !turnGapReached(existing.turn, turn)
    ) {
      continue;
    }

    const decision = await judgeMemberInclusion({
      llm: options.llm,
      route: options.route,
      reviewer,
      member: {
        id: options.identity.id,
        ...(options.identity.label ? { label: options.identity.label } : {}),
      },
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    });

    changed = true;
    const at = new Date(now()).toISOString();
    const member = {
      id: options.identity.id,
      ...(options.identity.label ? { label: options.identity.label } : {}),
    };

    if (decision.status === 'ok' && decision.include !== undefined) {
      verdicts[options.identity.id] = { include: decision.include, status: 'ok', turn, bootId: options.bootId };
      events.push({
        ...{ at, reviewerId: reviewer.id, reviewerName: reviewer.name },
        kind: 'member-verdict',
        member: { ...member, include: decision.include },
        elapsedMs: decision.elapsedMs,
      });
    } else {
      // 判不出来 → 不纳入，标记失败等重试。
      verdicts[options.identity.id] = { include: false, status: 'failed', turn, bootId: options.bootId };
      events.push({
        ...{ at, reviewerId: reviewer.id, reviewerName: reviewer.name },
        kind: 'member-verdict',
        member: { ...member, include: false },
        error: decision.status,
        elapsedMs: decision.elapsedMs,
      });
    }
    state.members[reviewer.id] = verdicts;
  }

  // 交给阶段二的判定视图：只有「判成功且纳入」才算纳入。
  const views = viewsFromState(state, options.reviewers);
  return { toolLists, memberVerdicts: views.memberVerdicts, events, changed, state };
}
