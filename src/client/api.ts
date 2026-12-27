// 宿主接口访问：审查员、审查组与会话级选择都走同一条路由。
//
// 全局状态走 GET（可带 ?session=），写操作走 POST + action。

import { API } from './constants.ts';
import type { Group, Reviewer, SessionSelection } from './types.ts';

/** 一次请求返回的完整状态（两份列表一起回，UI 不必分别拉）。 */
export interface State {
  reviewers: Reviewer[];
  groups: Group[];
}

/** 带本会话选择的状态。 */
export interface SessionState extends State {
  selection: SessionSelection | null;
}

async function call(method: 'GET' | 'POST', url: string, body?: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : `请求失败（${response.status}）`);
  return payload;
}

export async function request(method: 'GET' | 'POST', body?: unknown): Promise<State> {
  const payload = await call(method, API, body);
  return {
    reviewers: (payload.reviewers as Reviewer[] | undefined) ?? [],
    groups: (payload.groups as Group[] | undefined) ?? [],
  };
}

/** 读取某个会话的选择（含两份列表，避免再发一次请求）。 */
export async function loadSession(sessionId: string): Promise<SessionState> {
  const payload = await call('GET', `${API}?session=${encodeURIComponent(sessionId)}`);
  return {
    reviewers: (payload.reviewers as Reviewer[] | undefined) ?? [],
    groups: (payload.groups as Group[] | undefined) ?? [],
    selection: (payload.selection as SessionSelection | null | undefined) ?? null,
  };
}

/** 保存某个会话的选择。 */
export async function saveSession(sessionId: string, selection: SessionSelection): Promise<void> {
  await call('POST', API, { action: 'save-session', sessionId, ...selection });
}

/** 清掉某个会话的选择，回到「按全局启用状态生效」。 */
export async function clearSession(sessionId: string): Promise<void> {
  await call('POST', API, { action: 'clear-session', sessionId });
}
