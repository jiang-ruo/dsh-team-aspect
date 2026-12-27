// 客户端的数据类型：与宿主 reviewers/model.ts 的形状保持一致。

/** 工具审查条目：按工具名匹配。空集合表示"所有工具"。 */
export type ToolSpec = { kind: 'name'; pattern: string };

/** 目标对象条目。空集合表示"所有会话和成员"。 */
export type TargetSpec =
  | { kind: 'all' }
  | { kind: 'root' }
  | { kind: 'subagents' }
  | { kind: 'name'; pattern: string }
  | { kind: 'describe'; text: string };

export type TargetKind = 'name' | 'describe' | 'root' | 'subagents' | 'all';

/** 一位审查员（宿主返回的完整记录）。 */
export interface Reviewer {
  id: string;
  name: string;
  purpose: string;
  criteria: string;
  trigger: { tools: ToolSpec[] };
  targets: TargetSpec[];
  /** 所属审查组；缺省表示未分组。 */
  groupId?: string;
  enabled: boolean;
  createdAt: string;
}

/** 一个审查组：可整体启停。 */
export interface Group {
  id: string;
  name: string;
  enabled: boolean;
  createdAt: string;
}

/** 「添加审查员」表单的草稿。 */
export interface Draft {
  name: string;
  purpose: string;
  criteria: string;
  enabled: boolean;
  tools: ToolSpec[];
  toolValue: string;
  targets: TargetSpec[];
  targetKind: TargetKind;
  targetValue: string;
}

export const EMPTY_DRAFT: Draft = {
  name: '',
  purpose: '',
  criteria: '',
  enabled: false,
  tools: [],
  toolValue: '',
  targets: [],
  targetKind: 'describe',
  targetValue: '',
};

/** 目标对象可选的类型（下拉项）。 */
export const TARGET_CHOICES: { value: TargetKind; label: string }[] = [
  { value: 'root', label: '主会话' },
  { value: 'subagents', label: '团队其它成员' },
  { value: 'name', label: '指定成员' },
  { value: 'describe', label: '提示词描述审查对象(可随成员动态添加)' },
];

/** 客户端用到的 slots 能力（只声明用到的部分）。 */
export interface SlotsService {
  register(seat: Record<string, unknown>, component: unknown): (() => void) | undefined;
}

/** 客户端插件上下文（只声明用到的部分）。 */
export interface ClientContext {
  slots: SlotsService;
  effect(fn: () => (() => void) | void, label?: string): void;
}
