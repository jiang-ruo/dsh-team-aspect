// 全局工具目录：只增不减。
//
// 需求 §4A.2：阶段一要把「当前可用工具」连同**描述**一起交给模型，让它按用途判断，
// 而不是靠名字猜。工具会随插件增减，所以维护一份全局快照：
//   · 见到新名字 → 追加（名字 + 描述）；
//   · 工具被移除 → 不删（历史清单还要用，且删除不该触发重算）；
//   · 同名工具再次出现 → 不重复追加。
//
// 新审查员准备时直接用这份目录，等于一次匹配就是全量。

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { ToolCatalogEntry } from '../judge/stage-one.ts';
import { configDir } from './store.ts';

/** 工具目录文件。 */
export function toolCatalogFile(): string {
  return path.join(configDir(), 'tools.json');
}

/** 目录里的一条：工具名 + 描述 + 首次见到的时间。 */
export interface CatalogEntry extends ToolCatalogEntry {
  firstSeenAt: string;
}

function toStringList(value: unknown): CatalogEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: CatalogEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name : '';
    if (!name) continue;
    if (entries.some((entry) => entry.name === name)) continue;
    entries.push({
      name,
      description: typeof record.description === 'string' ? record.description : '',
      firstSeenAt: typeof record.firstSeenAt === 'string' ? record.firstSeenAt : new Date(0).toISOString(),
    });
  }
  return entries;
}

/** 读全局工具目录；文件缺失或损坏按空处理。 */
export async function readToolCatalog(): Promise<CatalogEntry[]> {
  try {
    const parsed = JSON.parse(await readFile(toolCatalogFile(), 'utf8')) as unknown;
    return toStringList(parsed);
  } catch {
    return [];
  }
}

/**
 * 把当前工具列表并入全局目录（只追加新名字），返回合并后的目录。
 * 没有任何新增时不写盘。
 */
export async function mergeToolCatalog(
  current: readonly ToolCatalogEntry[],
  now: () => number = Date.now,
): Promise<CatalogEntry[]> {
  const existing = await readToolCatalog();
  const known = new Set(existing.map((entry) => entry.name));
  const added: CatalogEntry[] = [];

  for (const tool of current) {
    if (!tool.name || known.has(tool.name)) continue;
    known.add(tool.name);
    added.push({
      name: tool.name,
      description: tool.description ?? '',
      firstSeenAt: new Date(now()).toISOString(),
    });
  }

  if (added.length === 0) return existing;

  const merged = [...existing, ...added];
  await mkdir(configDir(), { recursive: true });
  const target = toolCatalogFile();
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  await rename(temp, target);
  return merged;
}
