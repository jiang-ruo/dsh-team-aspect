// 审查员配置的 HTTP 接口（浏览器端读写）。
//
// 单一路径，GET 取列表，POST 按 action 执行 save / delete / toggle。
// 走 DSH 的 WebServer 注册，默认要求认证（与其它插件的 `/plugins/<id>/...` 一致）。

import { bumpEpoch } from '../state-epoch.ts';
import { parseGroupInput, parseReviewerInput } from '../reviewers/model.ts';
import type { Group, Reviewer, SessionSelection } from '../reviewers/model.ts';
import {
  clearSessionSelection,
  deleteGroup,
  deleteReviewer,
  listGroups,
  listReviewers,
  readSessionSelection,
  saveSessionSelection,
  setGroupEnabled,
  setReviewerEnabled,
  saveGroup,
  upsertReviewer,
} from '../reviewers/store.ts';

/** 接口路径。 */
export const REVIEWERS_PATH = '/plugins/dsh-team-aspect/reviewers';

/** 请求体上限，避免异常请求撑爆内存。 */
const MAX_BODY_BYTES = 64 * 1024;

interface RequestLike {
  method?: string;
  /** 完整请求地址，用来读 `?session=` 这类查询参数。 */
  url?: string;
  on(event: 'data', listener: (chunk: { toString(): string }) => void): void;
  on(event: 'end', listener: () => void): void;
  on(event: 'error', listener: (error: unknown) => void): void;
}

interface ResponseLike {
  writeHead(status: number, headers: Record<string, string>): void;
  end(body?: string): void;
}

/** WebServer 的最小形状。 */
export interface WebServerLike {
  register(route: {
    kind: 'exact';
    path: string;
    handler: (req: RequestLike, res: ResponseLike, peer?: unknown) => Promise<void> | void;
    auth?: 'required' | 'optional';
  }): unknown;
}

function send(res: ResponseLike, status: number, payload: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

/** 从请求地址里取 `session` 查询参数。 */
function sessionOf(url: string | undefined): string {
  if (!url) return '';
  const index = url.indexOf('?');
  if (index < 0) return '';
  const params = new URLSearchParams(url.slice(index + 1));
  return params.get('session') ?? '';
}

/** 统一回全量状态：任何一次写操作后 UI 都能直接刷新两份列表。 */
async function sendState(
  res: ResponseLike,
  next: { reviewers?: Reviewer[]; groups?: Group[] } = {},
): Promise<void> {
  send(res, 200, {
    reviewers: next.reviewers ?? (await listReviewers()),
    groups: next.groups ?? (await listGroups()),
  });
}

function readBody(req: RequestLike): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: string[] = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.toString().length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'));
        return;
      }
      chunks.push(chunk.toString());
    });
    req.on('end', () => {
      const text = chunks.join('').trim();
      if (!text) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * 把 WebServer 的注册返回值收敛成释放函数。
 * 不同版本可能返回函数、带 dispose 的对象，或什么都不返回。
 */
export function toDisposer(value: unknown): () => void {
  if (typeof value === 'function') return value as () => void;
  const record = value && typeof value === 'object' ? (value as { dispose?: unknown }) : undefined;
  if (record && typeof record.dispose === 'function') {
    return () => (record.dispose as () => void)();
  }
  return () => {};
}

/**
 * 注册审查员接口，返回释放函数。
 * 调用方必须把返回值挂到插件生命周期上，否则重新装载会撞
 * `duplicate exact route`。
 */
export function registerReviewerRoutes(server: WebServerLike): () => void {
  return toDisposer(server.register({
    kind: 'exact',
    path: REVIEWERS_PATH,
    auth: 'required',
    handler: async (req, res) => {
      const method = (req.method ?? 'GET').toUpperCase();

      if (method === 'GET') {
        const sessionId = sessionOf(req.url);
        send(res, 200, {
          reviewers: await listReviewers(),
          groups: await listGroups(),
          ...(sessionId ? { selection: (await readSessionSelection(sessionId)) ?? null } : {}),
        });
        return;
      }

      if (method !== 'POST') {
        send(res, 405, { error: '仅支持 GET / POST' });
        return;
      }

      let body: unknown;
      try {
        body = await readBody(req);
      } catch (error) {
        send(res, 400, { error: String(error instanceof Error ? error.message : error) });
        return;
      }

      const record = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
      const action = typeof record.action === 'string' ? record.action : '';

      if (action === 'save') {
        const parsed = parseReviewerInput(record.reviewer);
        if (!parsed.ok) {
          send(res, 400, { error: parsed.error });
          return;
        }
        const id = typeof record.id === 'string' ? record.id : undefined;
        await sendState(res, { reviewers: await upsertReviewer(parsed.value, id) });
        return;
      }

      if (action === 'delete') {
        if (typeof record.id !== 'string') {
          send(res, 400, { error: '缺少 id' });
          return;
        }
        await sendState(res, { reviewers: await deleteReviewer(record.id) });
        return;
      }

      if (action === 'toggle') {
        if (typeof record.id !== 'string' || typeof record.enabled !== 'boolean') {
          send(res, 400, { error: '缺少 id 或 enabled' });
          return;
        }
        await sendState(res, { reviewers: await setReviewerEnabled(record.id, record.enabled) });
        return;
      }

      if (action === 'save-group') {
        const parsed = parseGroupInput(record.group);
        if (!parsed.ok) {
          send(res, 400, { error: parsed.error });
          return;
        }
        const id = typeof record.id === 'string' ? record.id : undefined;
        const reviewerIds = Array.isArray(record.reviewerIds)
          ? record.reviewerIds.filter((value): value is string => typeof value === 'string')
          : [];
        const saved = await saveGroup(parsed.value, { ...(id ? { id } : {}), reviewerIds });
        await sendState(res, saved);
        return;
      }

      if (action === 'delete-group') {
        if (typeof record.id !== 'string') {
          send(res, 400, { error: '缺少 id' });
          return;
        }
        // 删组会连带把成员移出该组，所以两份列表都要重读。
        await deleteGroup(record.id);
        await sendState(res);
        return;
      }

      if (action === 'toggle-group') {
        if (typeof record.id !== 'string' || typeof record.enabled !== 'boolean') {
          send(res, 400, { error: '缺少 id 或 enabled' });
          return;
        }
        await sendState(res, { groups: await setGroupEnabled(record.id, record.enabled) });
        return;
      }

      if (action === 'save-session') {
        const sessionId = typeof record.sessionId === 'string' ? record.sessionId : '';
        if (!sessionId) {
          send(res, 400, { error: '缺少 sessionId' });
          return;
        }
        const selection = await saveSessionSelection(sessionId, {
          groupIds: Array.isArray(record.groupIds) ? record.groupIds.filter((v): v is string => typeof v === 'string') : [],
          reviewerIds: Array.isArray(record.reviewerIds)
            ? record.reviewerIds.filter((v): v is string => typeof v === 'string')
            : [],
          // 组内排除是成对数据，交给 store 的归一化去重/丢弃残项。
          excludedInGroup: Array.isArray(record.excludedInGroup)
            ? (record.excludedInGroup as SessionSelection['excludedInGroup'])
            : [],
        });
        send(res, 200, { selection });
        return;
      }

      if (action === 'clear-session') {
        const sessionId = typeof record.sessionId === 'string' ? record.sessionId : '';
        if (!sessionId) {
          send(res, 400, { error: '缺少 sessionId' });
          return;
        }
        await clearSessionSelection(sessionId);
        send(res, 200, { selection: null });
        return;
      }

      send(res, 400, { error: `未知 action: ${action || '(空)'}` });
    },
  }));
}
