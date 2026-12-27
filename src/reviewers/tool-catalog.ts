// 本会话的工具目录：一个会话一份，只增不减。
//
// 工具来自「本会话模型请求里实际带的 tools」（不是注册表根视图）。
//   · 见到新名字 → 追加（名字 + 描述），并把「代数（generation）」+1；
//   · 工具被移除 → 不删；同名再出现 → 不重复追加、代数不变。
//
// 审查员侧不再各存一份名字快照：谁准备好了就记下当时的代数，
// 代数一变（＝目录里出现了新工具）全部视为过期，下一轮统一重算。

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { ToolCatalogEntry } from '../judge/stage-one.ts';
import { sessionDir, sessionToolsFile } from './store.ts';

/** 目录里的一条：工具名 + 描述。 */
export interface CatalogEntry extends ToolCatalogEntry {}

/** 本会话目录的内存镜像：entries + 代数。 */
interface CatalogState {
  generation: number;
  entries: CatalogEntry[];
}

const cache = new Map<string, CatalogState>();
const SOURCE = 'request';

function normalize(value: unknown): CatalogState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { generation: 0, entries: [] };
  const record = value as Record<string, unknown>;
  if (record.source !== SOURCE) return { generation: 0, entries: [] }; // 旧格式/来源不明：不采信

  const entries: CatalogEntry[] = [];
  const rawTools = Array.isArray(record.tools) ? record.tools : [];
  for (const item of rawTools) {
    if (!item || typeof item !== 'object') continue;
    const tool = item as Record<string, unknown>;
    const name = typeof tool.name === 'string' ? tool.name : '';
    if (!name || entries.some((entry) => entry.name === name)) continue;
    entries.push({ name, description: typeof tool.description === 'string' ? tool.description : '' });
  }

  const generation = typeof record.generation === 'number' ? record.generation : entries.length;
  return { generation, entries };
}

/** 读本会话目录：内存优先；内存为空才读一次盘。 */
async function load(sessionId: string): Promise<CatalogState> {
  const cached = cache.get(sessionId);
  if (cached) return cached;
  try {
    const parsed = JSON.parse(await readFile(sessionToolsFile(sessionId), 'utf8')) as unknown;
    const state = normalize(parsed);
    cache.set(sessionId, state);
    return state;
  } catch {
    const empty: CatalogState = { generation: 0, entries: [] };
    cache.set(sessionId, empty);
    return empty;
  }
}

/** 当前目录条目（含描述）。 */
export async function readToolCatalog(sessionId: string): Promise<CatalogEntry[]> {
  if (!sessionId) return [];
  return (await load(sessionId)).entries;
}

/** 当前代数：目录出现新工具就会 +1。 */
export async function toolCatalogGeneration(sessionId: string): Promise<number> {
  if (!sessionId) return 0;
  return (await load(sessionId)).generation;
}

/**
 * 把本次请求的工具并入目录（只追加新名字）。返回合并后的条目与代数。
 * 没有新增时不写盘、代数不变。
 */
export async function mergeToolCatalog(
  sessionId: string,
  current: readonly ToolCatalogEntry[],
): Promise<CatalogState> {
  if (!sessionId) return { generation: 0, entries: [] };
  const state = await load(sessionId);
  const known = new Set(state.entries.map((entry) => entry.name));
  const added: CatalogEntry[] = [];

  for (const tool of current) {
    if (!tool.name || known.has(tool.name)) continue;
    known.add(tool.name);
    added.push({ name: tool.name, description: tool.description ?? '' });
  }

  if (added.length === 0) return state;

  const next: CatalogState = {
    generation: state.generation + 1,
    entries: [...state.entries, ...added],
  };
  cache.set(sessionId, next);

  await mkdir(sessionDir(sessionId), { recursive: true });
  const target = sessionToolsFile(sessionId);
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(
    temp,
    `${JSON.stringify({ source: SOURCE, generation: next.generation, tools: next.entries }, null, 2)}\n`,
    'utf8',
  );
  await rename(temp, target);
  return next;
}
