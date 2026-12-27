// 审查员与审查组的持久化。
//
// 全局生效（跨会话共享），落在 `~/.dsh/dsh-team-aspect/`：
//   reviewers.json  审查员列表
//   groups.json     审查组列表
// 写入串行化并采用「写临时文件 + 改名」，避免并发保存互相覆盖或留下半个文件。
// 读失败（文件不存在 / JSON 损坏）一律当作空列表，绝不让闸门因此崩掉。

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { normalizeGroup, normalizeReviewer } from './model.ts';
import type { Group, GroupInput, Reviewer, ReviewerInput } from './model.ts';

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

/** 新建或更新一个审查组（按 id 区分；组名不唯一约束）。 */
export function upsertGroup(input: GroupInput, id?: string): Promise<Group[]> {
  return serialized(async () => {
    const current = await listGroups();
    const index = id ? current.findIndex((group) => group.id === id) : -1;

    if (index >= 0 && current[index]) {
      const previous = current[index] as Group;
      current[index] = { ...previous, ...input };
    } else {
      current.push({ id: randomUUID(), ...input, createdAt: new Date().toISOString() });
    }

    await persistJson(groupsFile(), current);
    return current;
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
