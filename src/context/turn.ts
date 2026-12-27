// 本轮材料缓冲：只用内存，不读会话日志，本轮结束即丢弃。
//
// 来源（全部是事件，零读盘）：
//   agent/pre-step         → 本轮用户输入（消息此刻还没落盘，只能从 payload 拿）
//   llm/stream（旁听）     → 本轮 assistant 的推理与可见文字
//   tools/pre-execute      → 本轮已发生的工具调用（工具名 + 入参）
//   tools/result           → 上面这些调用的结果（成功 / 失败）
//
// 换轮（turn 变化）时清空；同一轮内的内容按到达顺序累积。

/** 一条已发生的调用。 */
export interface TurnCall {
  callId: string;
  name: string;
  arguments: string;
  outcome?: 'ok' | 'error';
}

/** 一个会话（agent）在本轮攒下的材料。 */
export interface TurnBuffer {
  turn?: number;
  /** 本轮用户输入（原样，不截断）。 */
  userTexts: string[];
  /** 本轮 assistant 的推理文本（原样累积）。 */
  thinking: string[];
  /** 本轮 assistant 的可见回复（原样累积）。 */
  replies: string[];
  /** 本轮已发生的工具调用。 */
  calls: TurnCall[];
  /** callId → 该调用在 calls 里的下标，用于回填结果。 */
  index: Map<string, number>;
  /** 本轮是否已经采集过工具集（同一轮只采一次）。 */
  toolsCaptured?: boolean;
}

const buffers = new Map<string, TurnBuffer>();

/** sessionId → 最近一次 pre-step 里的 agent 对象（阶段一准备时需要它）。 */
const agents = new Map<string, object>();

function emptyBuffer(): TurnBuffer {
  return { userTexts: [], thinking: [], replies: [], calls: [], index: new Map() };
}

/** 取（必要时新建）某会话的本轮缓冲。 */
export function bufferOf(sessionId: string): TurnBuffer {
  let buffer = buffers.get(sessionId);
  if (!buffer) {
    buffer = emptyBuffer();
    buffers.set(sessionId, buffer);
  }
  return buffer;
}

/** 是否在跟踪这个会话（旁听模型流时用来过滤别人的请求）。 */
export function isTracked(sessionId: string): boolean {
  return buffers.has(sessionId);
}

/**
 * 本轮开始：换轮就整体清空；同一轮只补用户输入。
 * 返回是否发生了换轮（调用方据此决定还需不需要做别的）。
 */
export function beginTurn(sessionId: string, turn: number, userTexts: readonly string[]): boolean {
  const buffer = bufferOf(sessionId);
  const changed = buffer.turn !== turn;
  if (changed) {
    const fresh = emptyBuffer();
    fresh.turn = turn;
    buffers.set(sessionId, fresh);
  }
  const target = bufferOf(sessionId);
  for (const text of userTexts) {
    if (text && !target.userTexts.includes(text)) target.userTexts.push(text);
  }
  return changed;
}

/** 旁听模型流：记下推理与可见文字。 */
export function noteReasoning(sessionId: string, text: string): void {
  if (!text) return;
  bufferOf(sessionId).thinking.push(text);
}

export function noteReply(sessionId: string, text: string): void {
  if (!text) return;
  bufferOf(sessionId).replies.push(text);
}

/** 一次工具调用即将执行：先记下来（判定时用的是「之前的」调用，所以要在记录前取快照）。 */
export function noteCall(sessionId: string, call: TurnCall): void {
  const buffer = bufferOf(sessionId);
  if (buffer.index.has(call.callId)) return;
  buffer.index.set(call.callId, buffer.calls.length);
  buffer.calls.push(call);
}

/** 回填某次调用的结果。 */
export function noteResult(sessionId: string, callId: string, outcome: 'ok' | 'error'): void {
  const buffer = bufferOf(sessionId);
  const at = buffer.index.get(callId);
  if (at === undefined) return;
  const call = buffer.calls[at];
  if (call) call.outcome = outcome;
}

/** 记下本会话的 agent，供后续（请求后激活）取用。 */
export function noteAgent(sessionId: string, agent: object): void {
  if (sessionId && agent) agents.set(sessionId, agent);
}

/** 取本会话的 agent。 */
export function agentOf(sessionId: string): object | undefined {
  return agents.get(sessionId);
}

/** 取本会话当前轮次（没开始过返回 undefined）。 */
export function turnOf(sessionId: string): number | undefined {
  return buffers.get(sessionId)?.turn;
}

/**
 * 标记「本轮的工具集已经采集过」。
 * 返回 true 表示这是本轮第一次请求（应当采集并激活阶段一）；
 * 同一轮里后续的 AI 步骤返回 false，不再重复采集与准备。
 */
export function claimToolsCapture(sessionId: string): boolean {
  const buffer = bufferOf(sessionId);
  if (buffer.toolsCaptured) return false;
  buffer.toolsCaptured = true;
  return true;
}

/** 判定用的快照：本轮用户输入 / 思考 / 回复 / 已发生调用（原样）。 */
export interface TurnMaterial {
  userTexts: string[];
  thinking: string;
  reply: string;
  calls: TurnCall[];
}

export function materialOf(sessionId: string): TurnMaterial {
  const buffer = buffers.get(sessionId);
  if (!buffer) return { userTexts: [], thinking: '', reply: '', calls: [] };
  return {
    userTexts: [...buffer.userTexts],
    thinking: buffer.thinking.join('\n\n'),
    reply: buffer.replies.join('\n\n'),
    calls: buffer.calls.map((call) => ({ ...call })),
  };
}

/** 清空某会话（测试用）。 */
export function resetTurn(sessionId: string): void {
  buffers.delete(sessionId);
  agents.delete(sessionId);
}
