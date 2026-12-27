// 条目的人话描述与等值判断。文案需与宿主 reviewers/model.ts 的对应函数一致。

import type { TargetSpec, ToolSpec } from './types.ts';

export function describeTool(spec: ToolSpec): string {
  return spec.kind === 'name' ? `指定工具：${spec.pattern}` : `说明：${spec.text}`;
}

export function describeTarget(spec: TargetSpec): string {
  if (spec.kind === 'all') return '所有会话和成员';
  if (spec.kind === 'root') return '主会话';
  if (spec.kind === 'subagents') return '团队其它成员';
  if (spec.kind === 'name') return `指定成员：${spec.pattern}`;
  return `说明：${spec.text}`;
}

export function sameSpec(a: ToolSpec | TargetSpec, b: ToolSpec | TargetSpec): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'name' && b.kind === 'name') return a.pattern === b.pattern;
  if (a.kind === 'describe' && b.kind === 'describe') return a.text === b.text;
  return true;
}
