// 判定记录落盘：一次判定请求一条，内含逐条审查员的结论。
//
// 位置：与该会话的其它文件放在一起 —— `~/.dsh/dsh-team-aspect/sessions/<sessionId>/records.jsonl`
// （同目录还有 selection.json / state.json / tools.json）。
// 需求 §6.2：只记拦截事件（deny / ask / timeout / error），放行不记。
// 同一文件里也记阶段一事件（kind: 'stage-one'），都只给人看。

import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { sessionDir } from '../reviewers/store.ts';
import type { ReviewCallResult, ReviewMode, ReviewResult, Verdict } from '../judge/stage-two.ts';
import type { ReviewSubject } from '../judge/stage-two.ts';

/** 一条判定记录。 */
export interface JudgeRecord {
  at: string;
  sessionId: string;
  agentId: string;
  agentKind: 'root' | 'subagent';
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

/** 从判定结果与审查员列表组装记录。 */
export function toJudgeRecord(input: {
  sessionId: string;
  agentId: string;
  agentKind: 'root' | 'subagent';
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
    agentId: input.agentId,
    agentKind: input.agentKind,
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
    raw: result.raw.slice(0, 4000),
  };
}
