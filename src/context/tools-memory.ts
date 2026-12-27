// 会话工具集记忆：来自真实模型请求里的 tools 数组。
//
// 为什么不直接用 `ctx.tools.getAll()`：那是注册表的根视图，不等于某个 agent / 预设
// 实际拿到的工具集（agent preset 会按作用域裁剪），实测只返回 8 个，而请求里有近 40 个。
//
// 所以在 `llm/stream` 旁听时，把本次请求的 tools（名字 + 描述）按会话记下来；
// 阶段一优先用它，取不到再退回注册表。

import type { ToolCatalogEntry } from '../judge/stage-one.ts';

const catalogs = new Map<string, ToolCatalogEntry[]>();

/** 记下某会话本次请求实际带的工具集（覆盖旧的，请求本身是最新真相）。 */
export function noteTools(sessionId: string, tools: unknown): number {
  if (!sessionId || !Array.isArray(tools)) return 0;

  const entries: ToolCatalogEntry[] = [];
  for (const item of tools) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name : '';
    if (!name) continue;
    if (entries.some((entry) => entry.name === name)) continue;
    entries.push({
      name,
      description: typeof record.description === 'string' ? record.description : '',
    });
  }

  if (entries.length > 0) catalogs.set(sessionId, entries);
  return entries.length;
}

/** 取某会话最近一次请求里的工具集。 */
export function knownTools(sessionId: string): ToolCatalogEntry[] {
  return catalogs.get(sessionId) ?? [];
}

/** 清空（测试用）。 */
export function resetTools(): void {
  catalogs.clear();
}
