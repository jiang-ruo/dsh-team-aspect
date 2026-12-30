// 审查记录读取接口（给会话上方的「审查」标签页用）。
//
// 只读：把该会话的 records.jsonl 原样读出来，取最后 N 条。
// 路径与会话其它文件同目录，见 audit/judge-log.ts。

import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { judgeLogPath } from '../audit/judge-log.ts';
import type { WebServerLike } from './reviewers.ts';

/** 接口路径。 */
export const RECORDS_PATH = '/plugins/dsh-team-aspect/records';

/** 一次最多返回多少条（取文件尾部）。 */
export const MAX_RECORDS = 200;

/** 读某会话的审查记录；文件不存在或内容坏掉都返回空数组。 */
export async function readRecords(sessionId: string, limit = MAX_RECORDS): Promise<unknown[]> {
  if (!sessionId) return [];
  try {
    const text = await readFile(judgeLogPath(sessionId), 'utf8');
    const lines = text.split('\n').filter((line) => line.trim().length > 0);
    const tail = lines.slice(Math.max(0, lines.length - limit));

    const records: unknown[] = [];
    for (const line of tail) {
      try {
        records.push(JSON.parse(line));
      } catch {
        // 单行坏掉就跳过，不让整份记录不可读
      }
    }
    return records;
  } catch {
    return [];
  }
}

function sessionOf(url: string | undefined): string {
  if (!url) return '';
  const index = url.indexOf('?');
  if (index < 0) return '';
  return new URLSearchParams(url.slice(index + 1)).get('session') ?? '';
}

/** 注册记录读取路由，返回移除函数（调用方必须挂到插件生命周期上）。 */
export function registerRecordsRoute(server: WebServerLike): () => void {
  return server.register({
    kind: 'exact',
    path: RECORDS_PATH,
    auth: 'required',
    handler: async (req: IncomingMessage & { url: string; method: string }, res: ServerResponse) => {
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(JSON.stringify(payload));
      };

      if (req.method.toUpperCase() !== 'GET') {
        send(405, { error: '仅支持 GET' });
        return;
      }

      const sessionId = sessionOf(req.url);
      if (!sessionId) {
        send(400, { error: '缺少 session 参数' });
        return;
      }

      send(200, { records: await readRecords(sessionId) });
    },
  });
}
