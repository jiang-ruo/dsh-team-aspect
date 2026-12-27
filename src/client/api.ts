// 宿主接口访问：审查员的读取与增删改都走同一条路由。

import { API } from './constants.ts';
import type { Reviewer } from './types.ts';

export async function request(method: 'GET' | 'POST', body?: unknown): Promise<Reviewer[]> {
  const response = await fetch(API, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = (await response.json()) as { reviewers?: Reviewer[]; error?: string };
  if (!response.ok) throw new Error(payload.error ?? `请求失败（${response.status}）`);
  return payload.reviewers ?? [];
}
