// 会话路由记忆：provider / model。
//
// 为什么需要：`session.requestHeader()` 在「第一个模型请求之前」是空的，
// 而阶段一在每轮开始（pre-step）就要跑——新会话的第一轮正好撞在这个空窗里，
// 拿不到路由就只能跳过准备。
//
// 解法：旁听 `llm/stream`，把每个会话实际使用的 provider/model 记下来；
// 之后 requestHeader 还没就绪时，用它兜底。

import type { Route } from '../judge/llm.ts';

const routes = new Map<string, Route>();

/** 记下某会话实际在用的路由。 */
export function noteRoute(sessionId: string, provider: unknown, model: unknown): void {
  if (!sessionId) return;
  if (typeof provider !== 'string' || !provider) return;
  if (typeof model !== 'string' || !model) return;
  routes.set(sessionId, { provider, model });
}

/** 取记忆中该会话的路由。 */
export function knownRoute(sessionId: string): Route | undefined {
  return routes.get(sessionId);
}

/** 清空（测试用）。 */
export function resetRoutes(): void {
  routes.clear();
}
