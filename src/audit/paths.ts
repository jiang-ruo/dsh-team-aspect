// 审计日志的落盘位置。
//
// 统一目录：`~/.dsh/dsh-team-aspect/logs/`。
// 需求 §6.1 要求「统一目录 / 工作区内」两档可配——那属于配置项，尚未实现，
// 现在固定用统一目录，避免把调试文件写进用户的工作区。

import os from 'node:os';
import path from 'node:path';

/** 插件数据根目录（统一目录档）。 */
export function dataRoot(): string {
  return path.join(os.homedir(), '.dsh', 'dsh-team-aspect');
}

/** 日志目录。 */
export function logsDir(): string {
  return path.join(dataRoot(), 'logs');
}
