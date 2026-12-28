// 审查员（reviewer）的数据模型与匹配规则。
//
// 字段（需求 §5.1）：
//   purpose / criteria  用户写的意图与判定条件。这两样就是「工具审查」的全部输入：
//                       阶段一把目的 + 判定条件 + 当前工具列表交给 LLM，得出
//                       「这个审查员要审哪些工具」，不再单独让用户写工具提示词。
//   targets             目标 agent：所有 / 主 agent / 所有子 agent / 按名字 /
//                       按自然语言描述（后者由阶段一判成员纳入）
//
// 同步层只下能确定的结论：目标名字匹配出 yes/no；自然语言条目交给阶段一裁决。
// 工具筛选**不在这里**：它读阶段一生成的工具清单（见 session state）。

/** 目标范围条目。 */
export type TargetSpec =
  | { kind: 'all' }
  | { kind: 'root' }
  | { kind: 'subagents' }
  | { kind: 'name'; pattern: string }
  | { kind: 'describe'; text: string };

/** 一条审查员配置。 */
export interface Reviewer {
  id: string;
  name: string;
  purpose: string;
  criteria: string;
  /** 目标范围集合；空集合等于「所有 agent」。 */
  targets: TargetSpec[];
  enabled: boolean;
}

/**
 * 审查组：一组审查员，可整体启停。
 * 成员关系**记录在组上**（`members` 是审查员 id 列表）；审查员不保存自己属于哪些组。
 * 一个审查员可以同时出现在多个组的 members 里。
 */
export interface Group {
  id: string;
  name: string;
  enabled: boolean;
  members: string[];
}

/** 新建审查组时的输入。 */
export interface GroupInput {
  name: string;
  enabled: boolean;
}

/** 把组的成员列表设成给定集合（去重，保序）。 */
export function withMembers(group: Group, reviewerIds: readonly string[]): Group {
  const members: string[] = [];
  for (const id of reviewerIds) {
    const trimmed = asString(id);
    if (trimmed && !members.includes(trimmed)) members.push(trimmed);
  }
  return { ...group, members };
}

/**
 * 会话级选择：本会话要启用哪些审查组 / 哪些审查员。
 * 两者可以混选（例如「组 1 + 不在组 1 的审查员 2」）；
 * `excludedReviewerIds` 记录「组已启用、但其中这些成员被单独关掉」。
 * 空对象（undefined）表示该会话没有单独设置，按全局启用状态全部生效。
 */
export interface SessionSelection {
  groupIds: string[];
  reviewerIds: string[];
  /**
   * 组内单独关掉：「在哪个组里关掉哪个成员」。
   * 只影响**这一个组**的覆盖，不牵连该成员的单独勾选、也不牵连它在其它组的归属。
   */
  excludedInGroup: { groupId: string; reviewerId: string }[];
}

/** 该成员是否在这个组里被单独关掉。 */
export function isExcludedInGroup(
  selection: SessionSelection,
  groupId: string,
  reviewerId: string,
): boolean {
  return (selection.excludedInGroup ?? []).some(
    (entry) => entry.groupId === groupId && entry.reviewerId === reviewerId,
  );
}

/**
 * 审查员是否被本会话选中：
 * 1. 单个勾选 → 生效（不受任何组的排除影响）；
 * 2. 否则看「包含它的组」：任一组被选中、且没有在这个组里被单独关掉 → 生效。
 *    例如 r1 同属 g1/g2，g1 里被关掉，但 g2 也被选中 → r1 仍然生效。
 * 没有会话设置时视为全部选中。
 */
export function isSelectedInSession(
  reviewer: Reviewer,
  selection: SessionSelection | undefined,
  groups: readonly Group[],
): boolean {
  if (!selection) return true;
  if (selection.reviewerIds.includes(reviewer.id)) return true;
  return groups.some(
    (group) =>
      group.members.includes(reviewer.id) &&
      selection.groupIds.includes(group.id) &&
      !isExcludedInGroup(selection, group.id, reviewer.id),
  );
}

/**
 * 审查员最终是否生效：自身启用，且包含它的组里**至少有一个**是启用的。
 * 没有被任何组收录 = 未分组，只看自身启用。
 */
export function isReviewerActive(reviewer: Reviewer, groups: readonly Group[]): boolean {
  if (!reviewer.enabled) return false;
  const containing = groups.filter((group) => group.members.includes(reviewer.id));
  if (containing.length === 0) return true;
  return containing.some((group) => group.enabled);
}

/** 新建/修改审查员时的输入。 */
export interface ReviewerInput {
  name: string;
  purpose: string;
  criteria: string;
  targets: TargetSpec[];
  enabled: boolean;
}

/** 发起这次调用的 agent 身份（同步可得的字段）。 */
export interface AgentIdentity {
  kind: 'root' | 'subagent';
  id: string;
  /** 显示名：子 agent 的 description / AgentTeams 的 agent-teams:<team>:<member>。 */
  label?: string;
  parentSession?: string;
}

/** 单个条目的匹配结论：名字类给出 yes/no，`defer` 表示同步判不了、要判定器裁决。 */
export type MatchResult = 'yes' | 'no' | 'defer';

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 解析目标条目；无法识别返回 undefined。 */
export function parseTargetSpec(raw: unknown): TargetSpec | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const record = raw as Record<string, unknown>;
  const kind = asString(record.kind);

  if (kind === 'all' || kind === 'root' || kind === 'subagents') return { kind };
  if (kind === 'name') {
    const pattern = typeof record.pattern === 'string' ? record.pattern.trim() : '';
    return pattern ? { kind: 'name', pattern } : undefined;
  }
  if (kind === 'describe') {
    const text = typeof record.text === 'string' ? record.text.trim() : '';
    return text ? { kind: 'describe', text } : undefined;
  }
  return undefined;
}

/** 校验来自 UI 的输入；不合法时给出可读原因。 */
export function parseReviewerInput(raw: unknown): { ok: true; value: ReviewerInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '输入不是对象' };
  const record = raw as Record<string, unknown>;

  const name = asString(record.name);
  if (!name) return { ok: false, error: '名称不能为空' };

  const purpose = asString(record.purpose);
  if (!purpose) return { ok: false, error: '目的不能为空' };

  const criteria = asString(record.criteria);
  if (!criteria) return { ok: false, error: '判定条件不能为空' };

  const targetsRaw = Array.isArray(record.targets) ? record.targets : [];
  const targets: TargetSpec[] = [];
  for (const entry of targetsRaw) {
    const spec = parseTargetSpec(entry);
    if (!spec) return { ok: false, error: '目标范围里有无法识别的条目' };
    targets.push(spec);
  }

  return {
    ok: true,
    value: {
      name,
      purpose,
      criteria,
      // 「所有」是默认值：不落盘成条目，空集合即代表它。
      targets: targets.filter((spec) => spec.kind !== 'all'),
      // 默认不启用：新建的审查员要显式打开「全局启用」才生效。
      enabled: record.enabled === true,
    },
  };
}

/** 校验审查组输入。 */
export function parseGroupInput(raw: unknown): { ok: true; value: GroupInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '输入不是对象' };
  const record = raw as Record<string, unknown>;

  const name = asString(record.name);
  if (!name) return { ok: false, error: '组名不能为空' };

  return { ok: true, value: { name, enabled: record.enabled === true } };
}

/** 把磁盘上的组记录收敛成当前格式；id/name 缺失则丢弃。 */
export function normalizeGroup(raw: unknown): Group | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const record = raw as Record<string, unknown>;
  const id = asString(record.id);
  const name = asString(record.name);
  if (!id || !name) return undefined;

  return {
    id,
    name,
    enabled: record.enabled === true,
    // 成员记在组上；缺字段按空组处理（手写配置时的兜底，不是格式兼容）。
    members: stringList(record.members),
  };
}

/** 把任意输入收成去重后的字符串数组。 */
function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const text = asString(item);
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

/** 名字匹配：忽略大小写的纯子串，不做通配或正则。 */
export function matchName(pattern: string, candidate: string): boolean {
  if (!pattern || !candidate) return false;

  return candidate.toLowerCase().includes(pattern.toLowerCase());
}

/**
 * 单个目标条目的匹配结论。
 * 提示词型（describe）不再"待判定"：结论由阶段一判好并缓存，这里只查结果；
 * 还没判过就先当不命中（阶段一会在本次调用前把它补上）。
 */
export function matchTargetSpec(
  spec: TargetSpec,
  identity: AgentIdentity,
  memberVerdicts?: Record<string, boolean>,
): MatchResult {
  if (spec.kind === 'all') return 'yes';
  if (spec.kind === 'root') return identity.kind === 'root' ? 'yes' : 'no';
  if (spec.kind === 'subagents') return identity.kind === 'subagent' ? 'yes' : 'no';
  if (spec.kind === 'describe') return memberVerdicts?.[identity.id] === true ? 'yes' : 'no';

  // name：对显示名（含 agent-teams 的 <team>:<member> 组合标签）与会话 id 都试一遍
  const candidates = [identity.label ?? '', identity.id].filter((value) => value.length > 0);
  return candidates.some((candidate) => matchName(spec.pattern, candidate)) ? 'yes' : 'no';
}

/** 目标范围集合是否命中：任一条目命中即算。空集合 = 所有 agent。 */
export function matchTargets(
  targets: readonly TargetSpec[],
  identity: AgentIdentity,
  memberVerdicts?: Record<string, boolean>,
): boolean {
  if (targets.length === 0) return true;
  return targets.some((spec) => matchTargetSpec(spec, identity, memberVerdicts) === 'yes');
}

/** 命中的审查员。 */
export interface ReviewerMatch {
  reviewer: Reviewer;
}

/** 阶段一交给阶段二的筛选用料。 */
export interface ReviewerFilter {
  /** reviewerId → 该审查员要审的工具清单。 */
  toolLists: ReadonlyMap<string, readonly string[]>;
  /** reviewerId → 成员 id → 是否纳入（提示词型目标的结论）。 */
  memberVerdicts: ReadonlyMap<string, Record<string, boolean>>;
}

/**
 * 从配置里挑出这次调用命中的审查员（阶段二 §4A.3 的同步筛选，不调模型）。
 *
 * 生效范围分两档：
 * - 会话没有单独设置（selection 为 undefined）：按全局启用状态（审查员 + 所属组）。
 * - 会话有设置：以会话选择为准，全局开关只作默认值。
 */
export function activeReviewers(
  reviewers: readonly Reviewer[],
  call: { name: string },
  identity: AgentIdentity,
  groups: readonly Group[] = [],
  selection?: SessionSelection,
  filter?: ReviewerFilter,
): ReviewerMatch[] {
  const matches: ReviewerMatch[] = [];

  for (const reviewer of reviewers) {
    if (selection) {
      if (!isSelectedInSession(reviewer, selection, groups)) continue;
    } else if (!isReviewerActive(reviewer, groups)) {
      continue;
    }

    // 工具必须在阶段一的清单里：没准备过的审查员不参与判定。
    const tools = filter?.toolLists.get(reviewer.id);
    if (!tools || !tools.includes(call.name)) continue;

    if (!matchTargets(reviewer.targets, identity, filter?.memberVerdicts.get(reviewer.id))) continue;

    matches.push({ reviewer });
  }

  return matches;
}

/** 把目标范围渲染成可读文本（给判定提示词与列表 UI 用）。 */
export function describeTargets(targets: readonly TargetSpec[]): string {
  if (targets.length === 0) return '所有会话和成员';
  return targets
    .map((spec) => {
      if (spec.kind === 'all') return '所有会话和成员';
      if (spec.kind === 'root') return '主会话';
      if (spec.kind === 'subagents') return '团队其它成员';
      if (spec.kind === 'name') return `指定成员：${spec.pattern}`;
      return `说明：${spec.text}`;
    })
    .join(' + ');
}

/** 把磁盘上的记录收敛成当前形状：缺字段按默认值补齐，无法识别的条目丢弃。 */
export function normalizeReviewer(raw: unknown): Reviewer | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const record = raw as Record<string, unknown>;
  const id = asString(record.id);
  const name = asString(record.name);
  if (!id || !name) return undefined;

  const targets: TargetSpec[] = Array.isArray(record.targets)
    ? record.targets.map(parseTargetSpec).filter((spec): spec is TargetSpec => spec !== undefined)
    : [];

  return {
    id,
    name,
    purpose: typeof record.purpose === 'string' ? record.purpose : '',
    criteria: typeof record.criteria === 'string' ? record.criteria : '',
    // 「所有」是默认值：不落盘成条目，空集合即代表它。
    targets: targets.filter((spec) => spec.kind !== 'all'),
    // 默认不启用：缺这个字段一律按停用处理。
    enabled: record.enabled === true,
  };
}
