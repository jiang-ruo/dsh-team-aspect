// 配置与会话数据的存储层：内存为主，磁盘只做持久化。
//
// 规则：
//   · 插件装载后第一次用到数据时，把全局配置（reviewers / groups）读一次进内存；
//     每个会话的选择 / 状态 / 工具目录也在该会话第一次被用到时读一次进内存。
//   · 运行期读的全部是内存，不再碰盘；写时先改内存，再原子落盘。
//   · 磁盘文件缺失或损坏一律当空，绝不让闸门因此崩掉。
//
// 目录布局（`~/.dsh/dsh-team-aspect/`）：
//   reviewers.json                  审查员（全局）
//   groups.json                     审查组（全局）
//   sessions/<会话>/selection.json  本会话启用哪些组/审查员
//   sessions/<会话>/state.json      阶段一产物
//   sessions/<会话>/tools.json      本会话工具目录（name + description，只增不减）

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { normalizeGroup, normalizeReviewer, withMembers } from './model.ts';
import type { Group, GroupInput, Reviewer, ReviewerInput, SessionSelection } from './model.ts';

/** 配置根目录。 */
export function configDir(): string {
  return path.join(os.homedir(), '.dsh', 'dsh-team-aspect');
}

export function reviewersFile(): string {
  return path.join(configDir(), 'reviewers.json');
}

export function groupsFile(): string {
  return path.join(configDir(), 'groups.json');
}

export function sessionDir(sessionId: string): string {
  return path.join(configDir(), 'sessions', sanitize(sessionId));
}

export function selectionFile(sessionId: string): string {
  return path.join(sessionDir(sessionId), 'selection.json');
}

export function stateFile(sessionId: string): string {
  return path.join(sessionDir(sessionId), 'state.json');
}

export function sessionToolsFile(sessionId: string): string {
  return path.join(sessionDir(sessionId), 'tools.json');
}

function sanitize(sessionId: string): string {
  return sessionId.replace(/[^\w.-]+/g, '_') || 'unknown';
}

// ------------------------------------------------------------------ 写队列 ---

const chains = new Map<string, Promise<unknown>>();

function serialized<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = chains.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  chains.set(key, next.catch(() => undefined));
  return next;
}

async function persistJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await rename(temp, file);
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.length > 0 && !out.includes(item)) out.push(item);
  }
  return out;
}

/** 归一化「组内排除」：成对存在才算，去重。 */
function exclusionList(value: unknown): { groupId: string; reviewerId: string }[] {
  if (!Array.isArray(value)) return [];
  const out: { groupId: string; reviewerId: string }[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const groupId = typeof record.groupId === 'string' ? record.groupId : '';
    const reviewerId = typeof record.reviewerId === 'string' ? record.reviewerId : '';
    if (!groupId || !reviewerId) continue;
    if (out.some((entry) => entry.groupId === groupId && entry.reviewerId === reviewerId)) continue;
    out.push({ groupId, reviewerId });
  }
  return out;
}

// ------------------------------------------------------------- 内存镜像 ---

let reviewersCache: Reviewer[] | undefined;
let groupsCache: Group[] | undefined;

const selectionCache = new Map<string, SessionSelection | null>();
const stateCache = new Map<string, SessionState>();

/** 全局配置首次使用时载入内存（只读一次）。 */
async function ensureGlobal(): Promise<void> {
  if (reviewersCache === undefined) {
    const parsed = await readJson(reviewersFile());
    reviewersCache = Array.isArray(parsed)
      ? parsed
          .map((entry) => normalizeReviewer(entry))
          .filter((entry): entry is Reviewer => entry !== undefined)
      : [];
  }
  if (groupsCache === undefined) {
    const parsed = await readJson(groupsFile());
    groupsCache = Array.isArray(parsed)
      ? parsed
          .map((entry) => normalizeGroup(entry))
          .filter((entry): entry is Group => entry !== undefined)
      : [];
  }
}

// ------------------------------------------------------------------ 审查员 ---

export async function listReviewers(): Promise<Reviewer[]> {
  await ensureGlobal();
  return reviewersCache ?? [];
}

function persistReviewers(reviewers: Reviewer[]): Reviewer[] {
  reviewersCache = reviewers;
  void serialized('global', () => persistJson(reviewersFile(), reviewers));
  return reviewers;
}

/** 新建或更新一条审查员（按 id 区分；改名不影响内部引用）。 */
export function upsertReviewer(input: ReviewerInput, id?: string): Promise<Reviewer[]> {
  return serialized('global', async () => {
    await ensureGlobal();
    const current = [...(reviewersCache ?? [])];
    const index = id ? current.findIndex((reviewer) => reviewer.id === id) : -1;

    if (index >= 0 && current[index]) {
      current[index] = { ...(current[index] as Reviewer), ...input };
      return persistReviewers(current);
    }

    current.push({ id: randomUUID(), ...input });
    return persistReviewers(current);
  });
}

export function deleteReviewer(id: string): Promise<Reviewer[]> {
  return serialized('global', async () => {
    await ensureGlobal();
    const next = (reviewersCache ?? []).filter((reviewer) => reviewer.id !== id);
    // 成员记在组上：删审查员时把它从各组成员里摘掉。
    const groups = (groupsCache ?? []).map((group) =>
      group.members.includes(id)
        ? { ...group, members: group.members.filter((memberId) => memberId !== id) }
        : group,
    );
    groupsCache = groups;
    void serialized('global', () => persistJson(groupsFile(), groups));
    return persistReviewers(next);
  });
}

export function setReviewerEnabled(id: string, enabled: boolean): Promise<Reviewer[]> {
  return serialized('global', async () => {
    await ensureGlobal();
    return persistReviewers(
      (reviewersCache ?? []).map((reviewer) => (reviewer.id === id ? { ...reviewer, enabled } : reviewer)),
    );
  });
}

// ------------------------------------------------------------------ 审查组 ---

export async function listGroups(): Promise<Group[]> {
  await ensureGlobal();
  return groupsCache ?? [];
}

/** 组保存后的完整状态。 */
export interface GroupSaveResult {
  groups: Group[];
  reviewers: Reviewer[];
}

export function saveGroup(
  input: GroupInput,
  options: { id?: string; reviewerIds: readonly string[] },
): Promise<GroupSaveResult> {
  return serialized('global', async () => {
    await ensureGlobal();
    const groups = [...(groupsCache ?? [])];
    const index = options.id ? groups.findIndex((group) => group.id === options.id) : -1;

    const base: Group =
      index >= 0 && groups[index]
        ? { ...(groups[index] as Group), ...input }
        : { id: randomUUID(), ...input, members: [] };
    // 成员记在组上：这次勾选的名单就是这个组的成员名单。
    const group = withMembers(base, options.reviewerIds);

    if (index >= 0) groups[index] = group;
    else groups.push(group);

    groupsCache = groups;
    await persistJson(groupsFile(), groups);

    return { groups, reviewers: reviewersCache ?? [] };
  });
}

export function deleteGroup(id: string): Promise<Group[]> {
  return serialized('global', async () => {
    await ensureGlobal();
    // 成员记录在组本身里，组一删成员关系自然消失，不用动审查员。
    const groups = (groupsCache ?? []).filter((group) => group.id !== id);
    groupsCache = groups;
    await persistJson(groupsFile(), groups);
    return groups;
  });
}

export function setGroupEnabled(id: string, enabled: boolean): Promise<Group[]> {
  return serialized('global', async () => {
    await ensureGlobal();
    const next = (groupsCache ?? []).map((group) => (group.id === id ? { ...group, enabled } : group));
    groupsCache = next;
    await persistJson(groupsFile(), next);
    return next;
  });
}

// --------------------------------------------------------------- 会话选择 ---

export async function readSessionSelection(sessionId: string): Promise<SessionSelection | undefined> {
  if (!sessionId) return undefined;
  if (!selectionCache.has(sessionId)) {
    const parsed = await readJson(selectionFile(sessionId));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      selectionCache.set(sessionId, null);
    } else {
      const record = parsed as Record<string, unknown>;
      selectionCache.set(sessionId, {
        groupIds: stringList(record.groupIds),
        reviewerIds: stringList(record.reviewerIds),
        excludedInGroup: exclusionList(record.excludedInGroup),
      });
    }
  }
  return selectionCache.get(sessionId) ?? undefined;
}

export function saveSessionSelection(
  sessionId: string,
  selection: SessionSelection,
): Promise<SessionSelection> {
  const normalized: SessionSelection = {
    groupIds: stringList(selection.groupIds),
    reviewerIds: stringList(selection.reviewerIds),
    excludedInGroup: exclusionList(selection.excludedInGroup),
  };
  selectionCache.set(sessionId, normalized);

  return serialized(sessionId, async () => {
    await persistJson(selectionFile(sessionId), normalized);
    return normalized;
  });
}

export function clearSessionSelection(sessionId: string): Promise<void> {
  selectionCache.set(sessionId, null);
  return serialized(sessionId, async () => {
    await rm(selectionFile(sessionId), { force: true });
  });
}

// --------------------------------------------------------------- 会话状态 ---

export interface ReviewerPrep {
  /** 准备时的审查员实质字段快照（目的 / 判定条件 / 工具审查提示词 / 目标范围）。 */
  reviewerSnapshot: string;
  /** 准备时本会话工具目录的代数；代数变了就说明出现了新工具，要重算。 */
  preparedGeneration: number;
  preparedTurn: number;
  bootId: string;
  /** 该审查员要审的工具清单（准备产物）。 */
  tools: string[];
  status: 'ok' | 'failed';
}

export interface MemberVerdict {
  include: boolean;
  status: 'ok' | 'failed';
  turn: number;
  bootId: string;
}

export interface SessionState {
  reviewers: Record<string, ReviewerPrep>;
  members: Record<string, Record<string, MemberVerdict>>;
}

export async function readSessionState(sessionId: string): Promise<SessionState> {
  const empty: SessionState = { reviewers: {}, members: {} };
  if (!sessionId) return empty;
  const cached = stateCache.get(sessionId);
  if (cached) return cached;

  const parsed = await readJson(stateFile(sessionId));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    stateCache.set(sessionId, empty);
    return empty;
  }
  const record = parsed as Record<string, unknown>;

  const reviewers: Record<string, ReviewerPrep> = {};
  const rawReviewers = record.reviewers;
  if (rawReviewers && typeof rawReviewers === 'object' && !Array.isArray(rawReviewers)) {
    for (const [id, value] of Object.entries(rawReviewers as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Record<string, unknown>;
      reviewers[id] = {
        reviewerSnapshot: typeof item.reviewerSnapshot === 'string' ? item.reviewerSnapshot : '',
        preparedGeneration: typeof item.preparedGeneration === 'number' ? item.preparedGeneration : 0,
        preparedTurn: typeof item.preparedTurn === 'number' ? item.preparedTurn : 0,
        bootId: typeof item.bootId === 'string' ? item.bootId : '',
        tools: stringList(item.tools),
        status: item.status === 'ok' ? 'ok' : 'failed',
      };
    }
  }

  const members: Record<string, Record<string, MemberVerdict>> = {};
  const rawMembers = record.members;
  if (rawMembers && typeof rawMembers === 'object' && !Array.isArray(rawMembers)) {
    for (const [reviewerId, value] of Object.entries(rawMembers as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const verdicts: Record<string, MemberVerdict> = {};
      for (const [memberId, verdict] of Object.entries(value as Record<string, unknown>)) {
        if (!verdict || typeof verdict !== 'object' || Array.isArray(verdict)) continue;
        const item = verdict as Record<string, unknown>;
        verdicts[memberId] = {
          include: item.include === true,
          status: item.status === 'ok' ? 'ok' : 'failed',
          turn: typeof item.turn === 'number' ? item.turn : 0,
          bootId: typeof item.bootId === 'string' ? item.bootId : '',
        };
      }
      members[reviewerId] = verdicts;
    }
  }

  const state: SessionState = { reviewers, members };
  stateCache.set(sessionId, state);
  return state;
}

export function writeSessionState(sessionId: string, state: SessionState): Promise<void> {
  stateCache.set(sessionId, state);
  return serialized(sessionId, async () => {
    await persistJson(stateFile(sessionId), state);
  });
}
