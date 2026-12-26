// 判定记录落盘（Step 4：每次判定一条）。
//
// 位置：与上下文快照同一个数据根，文件名 judge-<sessionId>.jsonl。
// Step 7 会把拦截记录独立成正式审计日志；这里先保证判定过程可查。

import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { dataRoot } from './snapshot-log.ts';
import type { JudgeCallResult } from '../judge/call.ts';
import type { JudgeInterceptor } from '../judge/prompt.ts';

/** 一条判定记录。 */
export interface JudgeRecord {
  at: string;
  sessionId: string;
  agentId: string;
  agentKind: 'root' | 'subagent';
  turn?: number;
  step?: number;
  interceptor: { id: string; name: string };
  call: { name: string; arguments: string };
  route: { provider: string; model: string };
  status: JudgeCallResult['status'];
  elapsedMs: number;
  /** 本次判定实际使用的 reasoning effort；缺省表示未指定（用适配器默认）。 */
  reasoningEffort?: string;
  verdict?: 'allow' | 'deny';
  reasons?: { interceptorId: string; text: string }[];
  error?: string;
  /** 原始模型输出，便于排查解析失败。 */
  raw?: string;
}

/** 判定日志路径。 */
export function judgeLogPath(cwd: string, sessionId: string): string {
  const safeId = sessionId.replace(/[^\w.-]+/g, '_') || 'unknown';
  return path.join(dataRoot(cwd), 'logs', `judge-${safeId}.jsonl`);
}

/** 追加一条判定记录。 */
export async function appendJudgeRecord(
  cwd: string,
  sessionId: string,
  record: JudgeRecord,
): Promise<string> {
  const target = judgeLogPath(cwd, sessionId);
  await mkdir(path.dirname(target), { recursive: true });
  await appendFile(target, `${JSON.stringify(record)}\n`, 'utf8');
  return target;
}

/** 从判定结果与拦截器组装记录（字段挑选集中在这里，便于日志格式统一）。 */
export function toJudgeRecord(input: {
  sessionId: string;
  agentId: string;
  agentKind: 'root' | 'subagent';
  turn?: number;
  step?: number;
  interceptor: JudgeInterceptor;
  call: { name: string; arguments: string };
  route: { provider: string; model: string };
  result: JudgeCallResult;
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
    interceptor: { id: input.interceptor.id, name: input.interceptor.name },
    call: input.call,
    route: input.route,
    status: result.status,
    elapsedMs: result.elapsedMs,
    ...(result.reasoningEffort ? { reasoningEffort: result.reasoningEffort } : {}),
    ...(result.verdict ? { verdict: result.verdict.verdict } : {}),
    ...(result.verdict ? { reasons: result.verdict.reasons } : {}),
    ...(result.error ? { error: result.error } : {}),
    raw: result.raw.slice(0, 4000),
  };
}
