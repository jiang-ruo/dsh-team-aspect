// 「同一次调用」与复审状态（需求 §4A.4）。
//
// 只在内存里维护：本次会话进程活着期间有效。需求 §4A.5 要求把待复审调用存进
// 会话状态（持久化），那属于「会话状态」那一块，还没做；这里先内存化，行为一致。
//
// 判定键 = 发起者 + 工具名 + 规范化参数 + 同一轮；并且必须紧邻上一次调用。

/** 一次 ask 之后留在会话里的状态。 */
export interface AskState {
  key: string;
  /** 上次 ask 涉及的审查员显示名，复审时要告诉模型。 */
  names: string[];
  /** 已经用掉的复审次数。 */
  reviews: number;
  /** 说明没通过（或次数用完）：此后同一次调用一律拒绝。 */
  dead: boolean;
}

interface SessionAskState {
  lastKey: string;
  ask?: AskState;
}

const sessions = new Map<string, SessionAskState>();

/** 递归按键名排序，抹掉键顺序差异。 */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) out[key] = canonical(source[key]);
    return out;
  }
  return value;
}

/** 规范化参数：解析后按键排序再序列化，抹掉键顺序/空格差异。 */
export function normalizeArguments(argumentsText: string): string {
  try {
    return JSON.stringify(canonical(JSON.parse(argumentsText)));
  } catch {
    return argumentsText.trim();
  }
}

/** 判定键：发起者 + 工具名 + 规范化参数 + 轮次。 */
export function callKey(input: {
  agentId: string;
  tool: string;
  argumentsText: string;
  turn?: number | undefined;
}): string {
  return [
    input.agentId,
    input.tool,
    normalizeArguments(input.argumentsText),
    input.turn === undefined ? '-' : String(input.turn),
  ].join('\u0000');
}

/** 每次调用进来先走一遍：更新「紧邻的上一次调用」并取出可用的 ask 状态。 */
export function beginCall(
  sessionId: string,
  key: string,
): { adjacent: boolean; ask?: AskState; dead: boolean } {
  const state = sessions.get(sessionId) ?? { lastKey: '' };
  const adjacent = state.lastKey === key && state.lastKey !== '';
  const ask = adjacent ? state.ask : undefined;

  state.lastKey = key;
  // 中间插入了别的调用 → 旧的 ask 作废，同一次调用再出现就是新调用。
  if (!adjacent) delete state.ask;
  sessions.set(sessionId, state);

  return { adjacent, ...(ask ? { ask } : {}), dead: Boolean(ask?.dead) };
}

/** 首判给出 ask 之后记住它，等下一次同一次调用来复审。 */
export function rememberAsk(sessionId: string, key: string, names: string[]): void {
  const state = sessions.get(sessionId);
  if (!state) return;
  state.ask = { key, names, reviews: 0, dead: false };
}

/** 复审用掉一次机会。 */
export function markReviewed(sessionId: string, key: string): void {
  const ask = sessions.get(sessionId)?.ask;
  if (ask && ask.key === key) ask.reviews += 1;
}

/** 复审没通过：此后同一次调用一律拒绝。 */
export function markDenied(sessionId: string, key: string): void {
  const ask = sessions.get(sessionId)?.ask;
  if (ask && ask.key === key) ask.dead = true;
}

/** 复审放行：清掉 ask，不再跟踪这次调用。 */
export function forgetAsk(sessionId: string): void {
  const state = sessions.get(sessionId);
  if (state) delete state.ask;
}

/** 清空某会话状态（测试与排查用）。 */
export function resetSession(sessionId: string): void {
  sessions.delete(sessionId);
}
