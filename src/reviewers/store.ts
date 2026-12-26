// 审查员配置的持久化。
//
// 全局生效（跨会话共享），落在 `~/.dsh/dsh-team-aspect/reviewers.json`。
// 写入串行化并采用「写临时文件 + 改名」，避免并发保存互相覆盖或留下半个文件。
// 读失败（文件不存在 / JSON 损坏）一律当作空列表，绝不让闸门因此崩掉。

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { normalizeReviewer } from './model.ts';
import type { Reviewer, ReviewerInput } from './model.ts';

/** 配置目录。 */
export function configDir(): string {
  return path.join(os.homedir(), '.dsh', 'dsh-team-aspect');
}

/** 配置文件路径。 */
export function reviewersFile(): string {
  return path.join(configDir(), 'reviewers.json');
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

async function persist(reviewers: Reviewer[]): Promise<Reviewer[]> {
  await mkdir(configDir(), { recursive: true });
  const target = reviewersFile();
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(reviewers, null, 2)}\n`, 'utf8');
  await rename(temp, target);
  return reviewers;
}

function serialized(task: () => Promise<Reviewer[]>): Promise<Reviewer[]> {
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
