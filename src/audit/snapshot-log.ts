// 判定输入的落盘（Step 3 用：让人能直接看采集到的内容）。
//
// 位置：工作区内的 `.dsh-team-aspect/logs/context-<sessionId>.jsonl`，
// 与会话日志分开存放，不污染仓库（该目录由用户自行决定是否 gitignore）。
// 工作区未知时退回 `~/.dsh/dsh-team-aspect/logs/`。
//
// Step 7 会把拦截记录单独落盘；这里只放调试用的判定输入快照。

import { appendFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { JudgeInputSnapshot } from '../context/collect.ts';

/** 工作区内放插件数据的目录名。 */
export const WORKSPACE_DATA_DIR = '.dsh-team-aspect';

/** 兜底目录（工作区未知时）。 */
export const HOME_DATA_DIR = path.join(os.homedir(), '.dsh', 'dsh-team-aspect');

/** 数据根目录：优先工作区，其次 home。 */
export function dataRoot(cwd: string): string {
  return cwd ? path.join(cwd, WORKSPACE_DATA_DIR) : HOME_DATA_DIR;
}

/** 某个会话的上下文快照日志路径。 */
export function snapshotLogPath(cwd: string, sessionId: string): string {
  const safeId = sessionId.replace(/[^\w.-]+/g, '_') || 'unknown';
  return path.join(dataRoot(cwd), 'logs', `context-${safeId}.jsonl`);
}

/** 追加一条快照。失败向上抛，由调用方决定是否吞掉。 */
export async function appendSnapshot(snapshot: JudgeInputSnapshot): Promise<string> {
  const target = snapshotLogPath(snapshot.cwd, snapshot.sessionId);
  await mkdir(path.dirname(target), { recursive: true });
  await appendFile(target, `${JSON.stringify(snapshot)}\n`, 'utf8');
  return target;
}
