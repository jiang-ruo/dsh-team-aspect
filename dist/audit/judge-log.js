// 判定记录落盘（Step 4：每次判定一条）。
//
// 位置：与上下文快照同一个数据根，文件名 judge-<sessionId>.jsonl。
// Step 7 会把拦截记录独立成正式审计日志；这里先保证判定过程可查。
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { dataRoot } from "./snapshot-log.js";
/** 判定日志路径。 */
export function judgeLogPath(cwd, sessionId) {
    const safeId = sessionId.replace(/[^\w.-]+/g, '_') || 'unknown';
    return path.join(dataRoot(cwd), 'logs', `judge-${safeId}.jsonl`);
}
/** 追加一条判定记录。 */
export async function appendJudgeRecord(cwd, sessionId, record) {
    const target = judgeLogPath(cwd, sessionId);
    await mkdir(path.dirname(target), { recursive: true });
    await appendFile(target, `${JSON.stringify(record)}\n`, 'utf8');
    return target;
}
/** 从判定结果与拦截器组装记录（字段挑选集中在这里，便于日志格式统一）。 */
export function toJudgeRecord(input) {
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
