// 审查员、审查组与会话级选择的持久化。
//
// 落在 `~/.dsh/dsh-team-aspect/`：
//   reviewers.json          审查员列表（全局）
//   groups.json             审查组列表（全局）
//   session-selections.json 会话级选择（哪个会话启用哪些组/审查员）
// 写入串行化并采用「写临时文件 + 改名」，避免并发保存互相覆盖或留下半个文件。
// 读失败（文件不存在 / JSON 损坏）一律当作空，绝不让闸门因此崩掉。

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { applyGroupMembership, normalizeGroup, normalizeReviewer } from './model.ts';
import type { Group, GroupInput, Reviewer, ReviewerInput, SessionSelection } from './model.ts';

/** 配置目录。 */
export function configDir(): string {
  return path.join(os.homedir(), '.dsh', 'dsh-team-aspect');
}

/** 配置文件路径。 */
export function reviewersFile(): string {
  return path.join(configDir(), 'reviewers.json');
}

/** 审查组配置文件路径。 */
export function groupsFile(): string {
  return path.join(configDir(), 'groups.json');
}

/** 会话级选择文件路径。 */
export function selectionsFile(): string {
  return path.join(configDir(), 'session-selections.json');
}

/** 会话状态文件路径（阶段一产物，程序读）。 */
export function sessionStateFile(): string {
  return path.join(configDir(), 'session-state.json');
}

/** 读全部审查员；任何异常都退化为空列表。 */
export async function listReviewers(): Promise<Reviewer[]> {
  try {
    const text = await readFile(reviewersFile(), 'utf8');
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => normalizeReviewer(entry))
      .filter((entry): entry is Reviewer => entry !== undefined);
  } catch {
    return [];
  }
}

/** 写入串行队列：并发保存按调用顺序落盘。 */
let writeChain: Promise<unknown> = Promise.resolve();

/** 原子写 JSON：先写临时文件再改名，读者永不会看到半个文件。 */
async function persistJson(file: string, value: unknown): Promise<void> {
  await mkdir(configDir(), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await rename(temp, file);
}

async function persist(reviewers: Reviewer[]): Promise<Reviewer[]> {
  await persistJson(reviewersFile(), reviewers);
  return reviewers;
}

function serialized<T>(task: () => Promise<T>): Promise<T> {
  const next = writeChain.then(task, task);
  writeChain = next.catch(() => undefined);
  return next;
}

/** 新建或更新一条审查员（同名不合并，按 id 区分）。 */
export function upsertReviewer(input: ReviewerInput, id?: string): Promise<Reviewer[]> {
  return serialized(async () => {
    const current = await listReviewers();
    const existingIndex = id ? current.findIndex((reviewer) => reviewer.id === id) : -1;

    if (existingIndex >= 0 && current[existingIndex]) {
      const previous = current[existingIndex];
      const updated: Reviewer = { ...previous, ...input };
      current[existingIndex] = updated;
      return persist(current);
    }

    const created: Reviewer = {
      id: randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    current.push(created);
    return persist(current);
  });
}

/** 删除一条审查员。 */
export function deleteReviewer(id: string): Promise<Reviewer[]> {
  return serialized(async () => {
    const current = await listReviewers();
    return persist(current.filter((reviewer) => reviewer.id !== id));
  });
}

/** 单条启停。 */
export function setReviewerEnabled(id: string, enabled: boolean): Promise<Reviewer[]> {
  return serialized(async () => {
    const current = await listReviewers();
    return persist(current.map((reviewer) => (reviewer.id === id ? { ...reviewer, enabled } : reviewer)));
  });
}

// ------------------------------------------------------------------- 审查组 ---

/** 读全部审查组；任何异常都退化为空列表。 */
export async function listGroups(): Promise<Group[]> {
  try {
    const text = await readFile(groupsFile(), 'utf8');
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => normalizeGroup(entry))
      .filter((entry): entry is Group => entry !== undefined);
  } catch {
    return [];
  }
}

/** 组保存后的完整状态。 */
export interface GroupSaveResult {
  groups: Group[];
  reviewers: Reviewer[];
}

/**
 * 新建或更新一个审查组，并按「组拉人」语义同步成员归属。
 * 成员关系仍存在审查员的 `groupId` 上（不引入第二份成员表），
 * 由 applyGroupMembership 计算增减。
 */
export function saveGroup(
  input: GroupInput,
  options: { id?: string; reviewerIds: readonly string[] },
): Promise<GroupSaveResult> {
  return serialized(async () => {
    const groups = await listGroups();
    const index = options.id ? groups.findIndex((group) => group.id === options.id) : -1;

    let group: Group;
    if (index >= 0 && groups[index]) {
      const previous = groups[index] as Group;
      group = { ...previous, ...input };
      groups[index] = group;
    } else {
      group = { id: randomUUID(), ...input, createdAt: new Date().toISOString() };
      groups.push(group);
    }
    await persistJson(groupsFile(), groups);

    const membership = applyGroupMembership(await listReviewers(), group.id, options.reviewerIds);
    if (membership.changed) await persist(membership.reviewers);

    return { groups, reviewers: membership.reviewers };
  });
}

/**
 * 删除审查组，并把其成员移出该组。
 * 不做这一步的话，组被删后成员会带着悬空 groupId 留在配置里。
 */
export function deleteGroup(id: string): Promise<Group[]> {
  return serialized(async () => {
    const groups = (await listGroups()).filter((group) => group.id !== id);
    const reviewers = await listReviewers();
    const ungrouped = reviewers.map((reviewer) => {
      if (reviewer.groupId !== id) return reviewer;
      const { groupId: _dropped, ...rest } = reviewer;
      return rest as Reviewer;
    });

    await persistJson(groupsFile(), groups);
    await persist(ungrouped);
    return groups;
  });
}

/** 整组启停。 */
export function setGroupEnabled(id: string, enabled: boolean): Promise<Group[]> {
  return serialized(async () => {
    const current = await listGroups();
    const next = current.map((group) => (group.id === id ? { ...group, enabled } : group));
    await persistJson(groupsFile(), next);
    return next;
  });
}

// --------------------------------------------------------------- 会话状态 ---

/** 阶段一给某个审查员备好的东西（需求 §4A.5）。 */
export interface ReviewerPrep {
  /** 生成时的审查员定义签名：被编辑过就要重算。 */
  reviewerSignature: string;
  /** 生成时全局工具目录的条目数。目录只增不减，变大就说明出现了新工具。 */
  preparedCatalogSize: number;
  /** 生成/失败时的轮次：失败后要「再过十轮」才重试。 */
  preparedTurn: number;
  /** 生成/失败时所在的插件装载实例：换一次装载＝「会话下次激活」，失败可重试。 */
  bootId: string;
  /** 这个审查员要审的工具清单。 */
  tools: string[];
  status: 'ok' | 'failed';
  error?: string;
  preparedAt: string;
}

/** 提示词型目标：某成员是否纳入某审查员。 */
export interface MemberVerdict {
  include: boolean;
  /** ok = 判出来了；failed = 判失败（本次按不纳入，后续重试）。 */
  status: 'ok' | 'failed';
  /** 判定时的轮次：失败后要「再过十轮」才重试。 */
  turn: number;
  /** 判定时所在的插件装载实例：换装载即视为「会话下次激活」。 */
  bootId: string;
  at: string;
}

/** 一个会话的阶段一产物。程序判断只读它，不读审计日志。 */
export interface SessionState {
  /** reviewerId → 准备结果。 */
  reviewers: Record<string, ReviewerPrep>;
  /** 提示词型目标：reviewerId → 成员 id → 结论。 */
  members: Record<string, Record<string, MemberVerdict>>;
}

/** 读某会话的状态；没有记录返回空壳。 */
export async function readSessionState(sessionId: string): Promise<SessionState> {
  const empty: SessionState = { reviewers: {}, members: {} };
  if (!sessionId) return empty;
  try {
    const parsed = JSON.parse(await readFile(sessionStateFile(), 'utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return empty;
    const entry = (parsed as Record<string, unknown>)[sessionId];
    if (!entry || typeof entry !== 'object') return empty;

    const record = entry as Record<string, unknown>;
    const reviewers: Record<string, ReviewerPrep> = {};
    const rawReviewers = record.reviewers;
    if (rawReviewers && typeof rawReviewers === 'object' && !Array.isArray(rawReviewers)) {
      for (const [id, value] of Object.entries(rawReviewers as Record<string, unknown>)) {
        if (!value || typeof value !== 'object') continue;
        const item = value as Record<string, unknown>;
        reviewers[id] = {
          reviewerSignature: typeof item.reviewerSignature === 'string' ? item.reviewerSignature : '',
          preparedCatalogSize: typeof item.preparedCatalogSize === 'number' ? item.preparedCatalogSize : 0,
          preparedTurn: typeof item.preparedTurn === 'number' ? item.preparedTurn : 0,
          bootId: typeof item.bootId === 'string' ? item.bootId : '',
          tools: stringList(item.tools),
          status: item.status === 'ok' ? 'ok' : 'failed',
          ...(typeof item.error === 'string' ? { error: item.error } : {}),
          preparedAt: typeof item.preparedAt === 'string' ? item.preparedAt : new Date(0).toISOString(),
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
            at: typeof item.at === 'string' ? item.at : new Date(0).toISOString(),
          };
        }
        members[reviewerId] = verdicts;
      }
    }

    return { reviewers, members };
  } catch {
    return empty;
  }
}

/** 写某会话的状态（按 sessionId 覆盖）。 */
export function writeSessionState(sessionId: string, state: SessionState): Promise<void> {
  return serialized(async () => {
    let map: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(await readFile(sessionStateFile(), 'utf8')) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        map = parsed as Record<string, unknown>;
      }
    } catch {
      // 首次写入
    }
    map[sessionId] = state;
    await persistJson(sessionStateFile(), map);
  });
}

/** 把任意输入收拾成去重后的字符串数组。 */
function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.length > 0 && !out.includes(item)) out.push(item);
  }
  return out;
}

/** 读某个会话的选择；没有记录返回 undefined（= 沿用全局启用状态）。 */
export async function readSessionSelection(sessionId: string): Promise<SessionSelection | undefined> {
  if (!sessionId) return undefined;
  try {
    const parsed = JSON.parse(await readFile(selectionsFile(), 'utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    const entry = (parsed as Record<string, unknown>)[sessionId];
    if (!entry || typeof entry !== 'object') return undefined;
    const record = entry as Record<string, unknown>;
    return {
      groupIds: stringList(record.groupIds),
      reviewerIds: stringList(record.reviewerIds),
      excludedReviewerIds: stringList(record.excludedReviewerIds),
    };
  } catch {
    return undefined;
  }
}

/** 保存某个会话的选择（按会话 id 覆盖）。 */
export function saveSessionSelection(
  sessionId: string,
  selection: SessionSelection,
): Promise<SessionSelection> {
  const normalized: SessionSelection = {
    groupIds: stringList(selection.groupIds),
    reviewerIds: stringList(selection.reviewerIds),
    excludedReviewerIds: stringList(selection.excludedReviewerIds),
  };

  return serialized(async () => {
    let map: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(await readFile(selectionsFile(), 'utf8')) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        map = parsed as Record<string, unknown>;
      }
    } catch {
      // 首次保存：文件还不存在
    }

    map[sessionId] = { ...normalized, updatedAt: new Date().toISOString() };
    await persistJson(selectionsFile(), map);
    return normalized;
  });
}

/** 清掉某个会话的选择，回到「沿用全局启用状态」。 */
export function clearSessionSelection(sessionId: string): Promise<void> {
  return serialized(async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(selectionsFile(), 'utf8'));
    } catch {
      return; // 没有文件 = 本来就没有选择
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    const map = parsed as Record<string, unknown>;
    if (!(sessionId in map)) return;
    delete map[sessionId];
    await persistJson(selectionsFile(), map);
  });
}
