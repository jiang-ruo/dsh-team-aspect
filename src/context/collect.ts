// 判定输入采集（Step 3：只采集 + 落盘，不做判定）。
//
// 采集四类信息（来源均已核实）：
//   1. 本轮用户最后输入   ← agent/pre-step 暂存（见 context/store.ts），回退到日志 user/message
//   2. 本轮 thinking      ← 会话日志 assistant/message 里的 reasoning 块
//   3. 本轮已可见回复     ← 同一事件的 text 块
//   4. 本 turn 已发生的工具调用与结果 ← 日志 tool/call + tool/result，按 data.turn 过滤
//
// 事件用 `session.readEvents()`（同步快照 API 已标记废弃，新代码不许用）。

import { readStash, textOfMessage } from './store.ts';

/** 截断上限：判定输入必须保持小，避免把整段历史塞给模型。 */
export const MAX_TEXT_CHARS = 2000;
export const MAX_ARGUMENT_CHARS = 800;

/** 会话事件的最小形状（只声明用到的字段）。 */
interface SessionEventLike {
  type: string;
  data?: unknown;
}

/** 会话的最小形状。 */
export interface SessionLike {
  header?: { id?: unknown; cwd?: unknown; origin?: unknown; parentSession?: unknown };
  readEvents?: () => Promise<readonly SessionEventLike[]>;
  /** 当前请求头，用来取判定器要跟随的路由。 */
  requestHeader?: () => { config?: { provider?: unknown; model?: unknown } } | undefined;
}

/** agent 的最小形状。 */
export interface AgentLike {
  id?: unknown;
  session?: SessionLike;
}

/** 闸门看到的调用（与 gate.ts 的 ToolCall 同形）。 */
export interface CalledTool {
  name: string;
  arguments?: unknown;
  callId?: string;
}

/** 一条已发生的工具调用记录。 */
export interface PriorToolCall {
  name: string;
  /** 参数原文，已截断。 */
  arguments: string;
  /** 结果：`ok` / `error` / 尚未结束时缺省。 */
  outcome?: 'ok' | 'error';
}

/** 采集出的判定输入快照。 */
export interface JudgeInputSnapshot {
  at: string;
  sessionId: string;
  cwd: string;
  agentId: string;
  agentKind: 'root' | 'subagent';
  /** 子 agent 的显示名（`subagent/descriptor` 的 label）。 */
  agentLabel?: string;
  delegationDepth?: number;
  parentSession?: string;
  turn?: number;
  step?: number;
  /** 本轮真人输入（暂存优先）。 */
  userTexts: string[];
  /** 本轮 thinking，已截断。 */
  thinking: string;
  /** 本轮已可见的回复文本，已截断。 */
  reply: string;
  /** 本 turn 已结束的工具调用。 */
  priorToolCalls: PriorToolCall[];
  /** 即将执行的这次调用。 */
  call: { name: string; arguments: string };
}

/**
 * 读子 agent 的显示名。
 * 来源：子会话日志里的 `subagent/descriptor`（其 label 来自 subagent 工具的 description；
 * AgentTeams 成员会写成 `agent-teams:<teamId>:<memberName>`）。
 */
export async function readAgentLabel(agent: AgentLike | undefined): Promise<string | undefined> {
  const session = agent?.session;
  if (!session?.readEvents) return undefined;
  try {
    const events = await session.readEvents();
    for (const event of events) {
      if (event.type !== 'subagent/descriptor') continue;
      const label = asRecord(event.data)?.label;
      if (typeof label === 'string' && label.trim()) return label.trim();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** 截断并标注省略量，便于日志里一眼看出被截了。 */
export function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}…(截断 ${text.length - limit} 字)`;
}

/** 参数统一转成字符串。 */
export function argumentsText(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value ?? '');
  } catch {
    return String(value);
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

/** 从 assistant 消息里分别抽 thinking 与可见文本。 */
function splitAssistantContent(message: unknown): { thinking: string; text: string } {
  const content = asRecord(message)?.content;
  if (!Array.isArray(content)) return { thinking: '', text: '' };

  const thinking: string[] = [];
  const text: string[] = [];
  for (const block of content) {
    const rec = asRecord(block);
    if (!rec || typeof rec.text !== 'string') continue;
    if (rec.type === 'reasoning') thinking.push(rec.text);
    else if (rec.type === 'text') text.push(rec.text);
  }
  return { thinking: thinking.join('\n').trim(), text: text.join('\n').trim() };
}

/**
 * 采集一次判定的输入。
 * 读不到会话（例如调用来自没有 session 的 agent）时返回 undefined，调用方直接放行。
 */
export async function collectSnapshot(
  agent: AgentLike | undefined,
  call: CalledTool,
): Promise<JudgeInputSnapshot | undefined> {
  const session = agent?.session;
  const header = session?.header;
  if (!session || !header) return undefined;

  const stash = readStash(agent as object | undefined);
  const events = (await session.readEvents?.()) ?? [];

  let turn = stash?.turn;
  if (turn === undefined) {
    for (const event of events) {
      const data = asRecord(event.data);
      if (typeof data?.turn === 'number') turn = Math.max(turn ?? 0, data.turn);
    }
  }

  // 本轮用户输入以 pre-step 暂存为准（那份确定属于当前 turn）；
  // 会话日志里的 user/message 事件不带 turn，只能作为"最后一句"的兜底，
  // 不能整段收集——否则每一轮都会把整场会话的用户输入全塞进判定输入。
  const stashedUserTexts = stash?.userTexts ?? [];
  let lastHumanText = '';
  const thinking: string[] = [];
  const reply: string[] = [];
  const priorToolCalls: PriorToolCall[] = [];
  const outcomeByCallId = new Map<string, 'ok' | 'error'>();
  let agentLabel: string | undefined;

  for (const event of events) {
    const data = asRecord(event.data);
    if (!data) continue;

    if (event.type === 'subagent/descriptor') {
      if (typeof data.label === 'string' && data.label.trim()) agentLabel = data.label.trim();
      continue;
    }

    if (event.type === 'user/message') {
      const source = asRecord(data.source);
      const text = textOfMessage(data);
      if (source?.kind === 'user' && text) lastHumanText = text;
      continue;
    }

    if (turn !== undefined && data.turn !== turn) continue;

    if (event.type === 'assistant/message') {
      const parts = splitAssistantContent(data.message);
      if (parts.thinking) thinking.push(parts.thinking);
      if (parts.text) reply.push(parts.text);
      continue;
    }

    if (event.type === 'tool/call') {
      const callId = typeof data.callId === 'string' ? data.callId : '';
      if (callId === call.callId) continue; // 正在执行的这次不重复计入"已发生"
      const name = typeof data.name === 'string' ? data.name : '';
      if (!name) continue;
      priorToolCalls.push({
        name,
        arguments: truncate(argumentsText(data.arguments), MAX_ARGUMENT_CHARS),
      });
      continue;
    }

    if (event.type === 'tool/result') {
      const message = asRecord(data.message);
      const toolCallId = typeof message?.toolCallId === 'string' ? message.toolCallId : '';
      if (toolCallId) outcomeByCallId.set(toolCallId, data.error ? 'error' : 'ok');
    }
  }

  // 结果事件按 callId 回填到对应的调用记录（日志顺序：先 tool/call 后 tool/result）。
  const callEvents = events.filter((event) => event.type === 'tool/call');
  for (let index = 0; index < priorToolCalls.length; index += 1) {
    const entry = priorToolCalls[index];
    if (!entry) continue;
    const callId = callEvents[index] ? asRecord(callEvents[index]?.data)?.callId : undefined;
    if (typeof callId === 'string') {
      const outcome = outcomeByCallId.get(callId);
      if (outcome) entry.outcome = outcome;
    }
  }

  return {
    at: new Date().toISOString(),
    sessionId: typeof header.id === 'string' ? header.id : String(header.id ?? ''),
    cwd: typeof header.cwd === 'string' ? header.cwd : '',
    agentId: typeof agent.id === 'string' ? agent.id : String(agent.id ?? ''),
    agentKind: header.origin === 'subagent' ? 'subagent' : 'root',
    ...(agentLabel ? { agentLabel } : {}),
    ...(typeof header.parentSession === 'string' ? { parentSession: header.parentSession } : {}),
    ...(turn !== undefined ? { turn } : {}),
    ...(stash?.step !== undefined ? { step: stash.step } : {}),
    userTexts: (stashedUserTexts.length > 0 ? stashedUserTexts : lastHumanText ? [lastHumanText] : []).map(
      (text) => truncate(text, MAX_TEXT_CHARS),
    ),
    thinking: truncate(thinking.join('\n\n'), MAX_TEXT_CHARS),
    reply: truncate(reply.join('\n\n'), MAX_TEXT_CHARS),
    priorToolCalls,
    call: {
      name: call.name,
      arguments: truncate(argumentsText(call.arguments), MAX_ARGUMENT_CHARS),
    },
  };
}
