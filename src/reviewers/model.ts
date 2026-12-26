// 审查员（reviewer）的数据模型与匹配规则。
//
// 两处范围都是"集合 + 可自然语言描述"，不用通配符这种隐式写法：
//   trigger.tools  触发工具：按工具名匹配，或用自然语言描述（交给判定器裁决）；
//                  空集合 = 任意工具。
//   targets        目标 agent：所有 agent / 主 agent / 所有子 agent / 按名字 /
//                  按自然语言描述；空集合 = 任意 agent。
//
// 同步层只下能确定的结论：名字匹配出 yes/no，自然语言条目返回 defer，
// 由判定器结合当前 agent 身份与调用参数裁决。
//
// 名字匹配：子串（忽略大小写）、`*` 通配、或 `/正则/`。这里的 `*` 只出现在用户
// 手写的 pattern 里，不是本插件自造的"任意"语义。

/** 触发工具条目。 */
export type ToolSpec =
  | { kind: 'name'; pattern: string }
  | { kind: 'describe'; text: string };

/** 目标范围条目。 */
export type TargetSpec =
  | { kind: 'all' }
  | { kind: 'root' }
  | { kind: 'subagents' }
  | { kind: 'name'; pattern: string }
  | { kind: 'describe'; text: string };

/** 触发条件：工具集合 + 参数匹配。 */
export interface ReviewerTrigger {
  /** 工具集合；空集合表示任意工具。 */
  tools: ToolSpec[];
  /** 参数匹配：空串表示不限制；`/re/flags` 或纯文本子串。 */
  match: string;
}

/** 一条审查员配置。 */
export interface Reviewer {
  id: string;
  name: string;
  purpose: string;
  criteria: string;
  trigger: ReviewerTrigger;
  /** 目标范围集合；空集合等于「所有 agent」。 */
  targets: TargetSpec[];
  enabled: boolean;
  createdAt: string;
}

/** 新建/修改审查员时的输入。 */
export interface ReviewerInput {
  name: string;
  purpose: string;
  criteria: string;
  trigger: ReviewerTrigger;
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

/** 单个条目的匹配结论。`defer` 表示同步判不了，需要判定器裁决。 */
export type MatchResult = 'yes' | 'no' | 'defer';

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 解析工具条目；无法识别返回 undefined。 */
export function parseToolSpec(raw: unknown): ToolSpec | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const record = raw as Record<string, unknown>;
  const kind = asString(record.kind);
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

  const triggerRaw = (record.trigger ?? {}) as Record<string, unknown>;
  const match = typeof triggerRaw.match === 'string' ? triggerRaw.match : '';
  if (match.startsWith('/') && !/^\/.*\/[a-z]*$/i.test(match)) {
    return { ok: false, error: '正则应写成 /pattern/flags，或以普通文本作子串匹配' };
  }

  const tools: ToolSpec[] = [];
  if (Array.isArray(triggerRaw.tools)) {
    for (const entry of triggerRaw.tools) {
      const spec = parseToolSpec(entry);
      if (!spec) return { ok: false, error: '触发工具里有无法识别的条目' };
      tools.push(spec);
    }
  }

  const targetsRaw = Array.isArray(record.targets) ? record.targets : [];
  const targets: TargetSpec[] = [];
  for (const entry of targetsRaw) {
    const spec = parseTargetSpec(entry);
    if (!spec) return { ok: false, error: '目标范围里有无法识别的条目' };
    targets.push(spec);
  }

  return {
    ok: true,
    value: { name, purpose, criteria, trigger: { tools, match }, targets, enabled: record.enabled !== false },
  };
}

/** 参数拍平成文本，供参数匹配使用。 */
export function callArgumentsText(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value ?? '');
  } catch {
    return String(value);
  }
}

/** 名字匹配：子串（忽略大小写）、带 `*` 的通配，以及 `/正则/`。 */
export function matchName(pattern: string, candidate: string): boolean {
  if (!pattern || !candidate) return false;

  const regex = /^\/(.*)\/([a-z]*)$/i.exec(pattern);
  if (regex) {
    try {
      return new RegExp(regex[1] ?? '', regex[2] || 'i').test(candidate);
    } catch {
      return false;
    }
  }

  if (pattern.includes('*')) {
    const source = pattern
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*');
    return new RegExp(`^${source}$`, 'i').test(candidate);
  }

  return candidate.toLowerCase().includes(pattern.toLowerCase());
}

/** 参数匹配：空串放过，`/正则/` 用正则，其余按子串。 */
export function matchesArgument(match: string, call: { arguments?: unknown }): boolean {
  if (!match) return true;
  const subject = callArgumentsText(call.arguments);
  const regex = /^\/(.*)\/([a-z]*)$/i.exec(match);
  if (regex) {
    try {
      return new RegExp(regex[1] ?? '', regex[2] ?? '').test(subject);
    } catch {
      return false; // 写坏的正则不该把闸门卡死
    }
  }
  return subject.includes(match);
}

/** 单个工具条目的匹配结论。 */
export function matchToolSpec(spec: ToolSpec, toolName: string): MatchResult {
  if (spec.kind === 'describe') return 'defer';
  return matchName(spec.pattern, toolName) ? 'yes' : 'no';
}

/** 工具集合的匹配结论：空集合表示任意工具。 */
export function matchTools(tools: readonly ToolSpec[], toolName: string): { matched: boolean; deferred: boolean } {
  if (tools.length === 0) return { matched: true, deferred: false };

  let deferred = false;
  for (const spec of tools) {
    const result = matchToolSpec(spec, toolName);
    if (result === 'yes') return { matched: true, deferred: false };
    if (result === 'defer') deferred = true;
  }
  return { matched: deferred, deferred };
}

/** 单个目标条目的匹配结论。 */
export function matchTargetSpec(spec: TargetSpec, identity: AgentIdentity): MatchResult {
  if (spec.kind === 'all') return 'yes';
  if (spec.kind === 'root') return identity.kind === 'root' ? 'yes' : 'no';
  if (spec.kind === 'subagents') return identity.kind === 'subagent' ? 'yes' : 'no';
  if (spec.kind === 'describe') return 'defer';

  // name：对显示名（含 agent-teams 的 <team>:<member> 组合标签）与会话 id 都试一遍
  const candidates = [identity.label ?? '', identity.id].filter((value) => value.length > 0);
  return candidates.some((candidate) => matchName(spec.pattern, candidate)) ? 'yes' : 'no';
}

/** 目标范围集合的匹配结论：任一条目为 yes 即命中；只有 defer 时标记「待判定」。 */
export function matchTargets(
  targets: readonly TargetSpec[],
  identity: AgentIdentity,
): { matched: boolean; deferred: boolean } {
  if (targets.length === 0) return { matched: true, deferred: false };

  let deferred = false;
  for (const spec of targets) {
    const result = matchTargetSpec(spec, identity);
    if (result === 'yes') return { matched: true, deferred: false };
    if (result === 'defer') deferred = true;
  }
  return { matched: deferred, deferred };
}

/** 命中的审查员及其是否需要判定器裁决「工具/目标是否适用」。 */
export interface ReviewerMatch {
  reviewer: Reviewer;
  /** 触发工具有自然语言描述，或目标范围有自然语言描述时，由判定器裁决。 */
  deferred: boolean;
  /** 便于日志定位：到底是工具还是目标在等裁决。 */
  deferredReason?: 'tools' | 'targets' | 'both';
}

/** 从配置里挑出这次调用命中的、已启用的审查员。 */
export function activeReviewers(
  reviewers: readonly Reviewer[],
  call: { name: string; arguments?: unknown },
  identity: AgentIdentity,
): ReviewerMatch[] {
  const matches: ReviewerMatch[] = [];

  for (const reviewer of reviewers) {
    if (!reviewer.enabled) continue;

    const tools = matchTools(reviewer.trigger.tools, call.name);
    if (!tools.matched) continue;
    if (!matchesArgument(reviewer.trigger.match, call)) continue;

    const target = matchTargets(reviewer.targets, identity);
    if (!target.matched) continue;

    const deferred = tools.deferred || target.deferred;
    matches.push({
      reviewer,
      deferred,
      ...(deferred
        ? {
            deferredReason:
              tools.deferred && target.deferred ? 'both' : tools.deferred ? 'tools' : 'targets',
          }
        : {}),
    });
  }

  return matches;
}

/** 把工具集合渲染成可读文本（给判定提示词与列表 UI 用）。 */
export function describeTools(tools: readonly ToolSpec[]): string {
  if (tools.length === 0) return '任意工具';
  return tools
    .map((spec) => (spec.kind === 'name' ? `名字匹配 ${spec.pattern}` : `按描述：${spec.text}`))
    .join(' + ');
}

/** 把目标范围渲染成可读文本（给判定提示词与列表 UI 用）。 */
export function describeTargets(targets: readonly TargetSpec[]): string {
  if (targets.length === 0) return '所有 agent';
  return targets
    .map((spec) => {
      if (spec.kind === 'all') return '所有 agent';
      if (spec.kind === 'root') return '主 agent';
      if (spec.kind === 'subagents') return '所有子 agent';
      if (spec.kind === 'name') return `名字匹配 ${spec.pattern}`;
      return `按描述：${spec.text}`;
    })
    .join(' + ');
}

/**
 * 把磁盘上的旧格式收敛成当前格式：
 * - 旧 `trigger.tool`（字符串，`*` 表示任意）→ `trigger.tools`（空集合表示任意）
 * - 旧 `target`（单值 root/subagent/all）→ `targets`（集合）
 */
export function normalizeReviewer(raw: unknown): Reviewer | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const record = raw as Record<string, unknown>;
  const id = asString(record.id);
  const name = asString(record.name);
  if (!id || !name) return undefined;

  const triggerRaw = (record.trigger ?? {}) as Record<string, unknown>;
  const tools: ToolSpec[] = Array.isArray(triggerRaw.tools)
    ? triggerRaw.tools.map(parseToolSpec).filter((spec): spec is ToolSpec => spec !== undefined)
    : [];
  if (tools.length === 0) {
    const legacyTool = asString(triggerRaw.tool);
    if (legacyTool && legacyTool !== '*') tools.push({ kind: 'name', pattern: legacyTool });
  }

  const targets: TargetSpec[] = Array.isArray(record.targets)
    ? record.targets.map(parseTargetSpec).filter((spec): spec is TargetSpec => spec !== undefined)
    : [];
  if (targets.length === 0) {
    const legacyTarget = asString(record.target);
    if (legacyTarget === 'root') targets.push({ kind: 'root' });
    else if (legacyTarget === 'subagent') targets.push({ kind: 'subagents' });
  }

  return {
    id,
    name,
    purpose: typeof record.purpose === 'string' ? record.purpose : '',
    criteria: typeof record.criteria === 'string' ? record.criteria : '',
    trigger: { tools, match: typeof triggerRaw.match === 'string' ? triggerRaw.match : '' },
    targets,
    enabled: record.enabled !== false,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date(0).toISOString(),
  };
}
