// 宿主接口访问：审查员与审查组的读取、增删改都走同一条路由。

import { API } from './constants.ts';
import type { Group, Reviewer } from './types.ts';

/** 一次请求返回的完整状态（两份列表一起回，UI 不必分别拉）。 */
export interface State {
  reviewers: Reviewer[];
  groups: Group[];
}

export async function request(method: 'GET' | 'POST', body?: unknown): Promise<State> {
  const response = await fetch(API, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = (await response.json()) as { reviewers?: Reviewer[]; groups?: Group[]; error?: string };
  if (!response.ok) throw new Error(payload.error ?? `请求失败（${response.status}）`);
  return { reviewers: payload.reviewers ?? [], groups: payload.groups ?? [] };
}
