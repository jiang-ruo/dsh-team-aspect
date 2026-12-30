// 判定记录落盘：一次判定请求一条，内含逐条审查员的结论。
//
// 位置：与该会话的其它文件放在一起 —— `~/.dsh/dsh-team-aspect/sessions/<sessionId>/records.jsonl`
// （同目录还有 selection.json / state.json / tools.json）。
// 记录口径：只要「判定需要审查」（命中审查员并真的走了判定请求）就记一条，
// 不看结论是 allow / deny / ask / 失败；记录里带上这次发给模型的提示词与模型原始返回。
// 同一文件里也记阶段一事件（kind: 'stage-one'），都只给人看。

import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { sessionDir } from '../reviewers/store.ts';
import type { ReviewCallResult, ReviewMode, ReviewResult, Verdict } from '../judge/stage-two.ts';
import type { ReviewSubject } from '../judge/stage-two.ts';

/** 会话来源的原始元数据：排查「这条记录到底来自哪种会话」用。 */
export interface SessionMeta {
  id: string;
  /** 缺失＝普通会话（主会话）；subagent / side / rewind / 将来新增的类别。 */
  origin?: string;
  /** 直接创建者（子会话的父会话；rewind 会话指向被归档的源会话）。 */
  parentSession?: string;
  /** 委派深度：主会话没有，子会话为父级 +1。 */
  delegationDepth?: number;
  /** 该会话由哪个 agent preset 组合而来。 */
  agentPreset?: string;
  /** 是否带 fork 继承的事件前缀。 */
  isSeeded?: boolean;
  /** 工作目录。 */
  cwd?: string;
  /** 会话创建时间（epoch 毫秒）。 */
  createdAt?: number;
}

/** 一条判定记录。 */
export interface JudgeRecord {
  at: string;
  sessionId: string;
  /** 会话来源元数据（原样记录，不做加工）。 */
  session?: SessionMeta;
  agentId: string;
  agentKind: 'root' | 'subagent';
  /** 这次调用的 callId，可与同一调用的 tool-call 记录对齐。 */
  callId?: string;
  turn?: number;
  step?: number;
  /** first = 首判；review = 复审。 */
  mode: ReviewMode;
  /** 本次参与判定的审查员。 */
  reviewers: { id: string }[];
  call: { name: string; arguments: string };
  route: { provider: string; model: string };
  status: ReviewCallResult['status'];
  elapsedMs: number;
  reasoningEffort?: string;
  /** 合并后的结论（最严）。 */
  verdict?: Verdict;
  /** 逐条结论。 */
  results?: ReviewResult[];
  error?: string;
  /** 原始模型输出，便于排查解析失败。 */
  raw?: string;
  /** 本次判定实际发送的提示词（原样留档）。 */
  prompt?: { system: string; user: string };
}

/** 判定记录文件：与该会话的其它文件同目录。 */
export function judgeLogPath(sessionId: string): string {
  return path.join(sessionDir(sessionId), 'records.jsonl');
}

async function appendLine(sessionId: string, payload: unknown): Promise<string> {
  const target = judgeLogPath(sessionId);
  await mkdir(path.dirname(target), { recursive: true });
  await appendFile(target, `${JSON.stringify(payload)}\n`, 'utf8');
  return target;
}

/** 追加一条判定记录。 */
export function appendJudgeRecord(sessionId: string, record: JudgeRecord): Promise<string> {
  return appendLine(sessionId, record);
}

/** 追加一条阶段一事件（生成工具清单 / 成员纳入 / 失败）。 */
export function appendStageOneRecord(sessionId: string, payload: Record<string, unknown>): Promise<string> {
  return appendLine(sessionId, { kind: 'stage-one', ...payload });
}

/** 闸门停在哪一步：用于解释「这次调用为什么没被审查」。 */
export type ToolCallStage =
  | 'no-candidates' // 本会话没有任何生效的审查员
  | 'no-route' // 拿不到会话路由，判定无法进行
  | 'no-match' // 有审查员，但没有一个命中本次调用
  | 'dead' // 同一次调用已用掉复审机会，直接拒
  | 'judged' // 真的跑了判定请求
  | 'error'; // 闸门内部出错（放行）

/** 一次工具调用的兜底记录：不论是否命中审查员都写一条。 */
export interface ToolCallRecord {
  kind: 'tool-call';
  at: string;
  sessionId: string;
  session?: SessionMeta;
  agentId: string;
  agentKind: 'root' | 'subagent';
  turn?: number;
  step?: number;
  callId?: string;
  call: { name: string; arguments: string };
  /** 是否真的跑了判定请求。 */
  reviewed: boolean;
  /** 参与判定的审查员 id。 */
  reviewers?: string[];
  /** 停在哪一步。 */
  stage: ToolCallStage;
  /** 闸门最终决定。 */
  decision: 'allow' | 'deny';
}

/** 追加一条工具调用记录。 */
export function appendToolCallRecord(sessionId: string, record: ToolCallRecord): Promise<string> {
  return appendLine(sessionId, record);
}

/** 组装工具调用记录（字段挑选集中在这里，保证格式统一）。 */
export function toToolCallRecord(input: {
  sessionId: string;
  session?: SessionMeta;
  agentId: string;
  agentKind: 'root' | 'subagent';
  turn?: number;
  step?: number;
  callId?: string;
  call: { name: string; arguments: string };
  reviewed: boolean;
  reviewers?: readonly string[];
  stage: ToolCallStage;
  decision: 'allow' | 'deny';
  now?: number;
}): ToolCallRecord {
  return {
    kind: 'tool-call',
    at: new Date(input.now ?? Date.now()).toISOString(),
    sessionId: input.sessionId,
    ...(input.session ? { session: input.session } : {}),
    agentId: input.agentId,
    agentKind: input.agentKind,
    ...(input.turn !== undefined ? { turn: input.turn } : {}),
    ...(input.step !== undefined ? { step: input.step } : {}),
    ...(input.callId ? { callId: input.callId } : {}),
    call: input.call,
    reviewed: input.reviewed,
    ...(input.reviewers && input.reviewers.length > 0 ? { reviewers: [...input.reviewers] } : {}),
    stage: input.stage,
    decision: input.decision,
  };
}

/** 从判定结果与审查员列表组装记录。 */
export function toJudgeRecord(input: {
  sessionId: string;
  /** 会话来源元数据。 */
  session?: SessionMeta;
  agentId: string;
  agentKind: 'root' | 'subagent';
  /** 这次调用的 callId。 */
  callId?: string;
  turn?: number;
  step?: number;
  mode: ReviewMode;
  subjects: readonly ReviewSubject[];
  call: { name: string; arguments: string };
  route: { provider: string; model: string };
  result: ReviewCallResult;
  merged?: { verdict: Verdict; blocking: readonly ReviewResult[] };
  now?: number;
}): JudgeRecord {
  const { result } = input;
  return {
    at: new Date(input.now ?? Date.now()).toISOString(),
    sessionId: input.sessionId,
    ...(input.session ? { session: input.session } : {}),
    agentId: input.agentId,
    agentKind: input.agentKind,
    ...(input.callId ? { callId: input.callId } : {}),
    ...(input.turn !== undefined ? { turn: input.turn } : {}),
    ...(input.step !== undefined ? { step: input.step } : {}),
    mode: input.mode,
    reviewers: input.subjects.map((subject) => ({ id: subject.id })),
    call: input.call,
    route: input.route,
    status: result.status,
    elapsedMs: result.elapsedMs,
    ...(result.reasoningEffort ? { reasoningEffort: result.reasoningEffort } : {}),
    ...(input.merged ? { verdict: input.merged.verdict } : {}),
    ...(result.results ? { results: result.results } : {}),
    ...(result.error ? { error: result.error } : {}),
    ...(result.prompt ? { prompt: result.prompt } : {}),
    raw: result.raw,
  };
}
