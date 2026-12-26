// 判定输入采集（Step 3：只采集 + 落盘，不做判定）。
//
// 采集四类信息（来源均已核实）：
//   1. 本轮用户最后输入   ← agent/pre-step 暂存（见 context/store.ts），回退到日志 user/message
//   2. 本轮 thinking      ← 会话日志 assistant/message 里的 reasoning 块
//   3. 本轮已可见回复     ← 同一事件的 text 块
//   4. 本 turn 已发生的工具调用与结果 ← 日志 tool/call + tool/result，按 data.turn 过滤
//
// 事件用 `session.readEvents()`（同步快照 API 已标记废弃，新代码不许用）。
import { readStash, textOfMessage } from "./store.js";
/** 截断上限：判定输入必须保持小，避免把整段历史塞给模型。 */
export const MAX_TEXT_CHARS = 2000;
export const MAX_ARGUMENT_CHARS = 800;
/** 截断并标注省略量，便于日志里一眼看出被截了。 */
export function truncate(text, limit) {
    if (text.length <= limit)
        return text;
    return `${text.slice(0, limit)}…(截断 ${text.length - limit} 字)`;
}
/** 参数统一转成字符串。 */
export function argumentsText(value) {
    if (typeof value === 'string')
        return value;
    try {
        return JSON.stringify(value ?? '');
    }
    catch {
        return String(value);
    }
}
function asRecord(value) {
    return value && typeof value === 'object' ? value : undefined;
}
/** 从 assistant 消息里分别抽 thinking 与可见文本。 */
function splitAssistantContent(message) {
    const content = asRecord(message)?.content;
    if (!Array.isArray(content))
        return { thinking: '', text: '' };
    const thinking = [];
    const text = [];
    for (const block of content) {
        const rec = asRecord(block);
        if (!rec || typeof rec.text !== 'string')
            continue;
        if (rec.type === 'reasoning')
            thinking.push(rec.text);
        else if (rec.type === 'text')
            text.push(rec.text);
    }
    return { thinking: thinking.join('\n').trim(), text: text.join('\n').trim() };
}
/**
 * 采集一次判定的输入。
 * 读不到会话（例如调用来自没有 session 的 agent）时返回 undefined，调用方直接放行。
 */
export async function collectSnapshot(agent, call) {
    const session = agent?.session;
    const header = session?.header;
    if (!session || !header)
        return undefined;
    const stash = readStash(agent);
    const events = (await session.readEvents?.()) ?? [];
    let turn = stash?.turn;
    if (turn === undefined) {
        for (const event of events) {
            const data = asRecord(event.data);
            if (typeof data?.turn === 'number')
                turn = Math.max(turn ?? 0, data.turn);
        }
    }
    // 本轮用户输入以 pre-step 暂存为准（那份确定属于当前 turn）；
    // 会话日志里的 user/message 事件不带 turn，只能作为"最后一句"的兜底，
    // 不能整段收集——否则每一轮都会把整场会话的用户输入全塞进判定输入。
    const stashedUserTexts = stash?.userTexts ?? [];
    let lastHumanText = '';
    const thinking = [];
    const reply = [];
    const priorToolCalls = [];
    const outcomeByCallId = new Map();
    for (const event of events) {
        const data = asRecord(event.data);
        if (!data)
            continue;
        if (event.type === 'user/message') {
            const source = asRecord(data.source);
            const text = textOfMessage(data);
            if (source?.kind === 'user' && text)
                lastHumanText = text;
            continue;
        }
        if (turn !== undefined && data.turn !== turn)
            continue;
        if (event.type === 'assistant/message') {
            const parts = splitAssistantContent(data.message);
            if (parts.thinking)
                thinking.push(parts.thinking);
            if (parts.text)
                reply.push(parts.text);
            continue;
        }
        if (event.type === 'tool/call') {
            const callId = typeof data.callId === 'string' ? data.callId : '';
            if (callId === call.callId)
                continue; // 正在执行的这次不重复计入"已发生"
            const name = typeof data.name === 'string' ? data.name : '';
            if (!name)
                continue;
            priorToolCalls.push({
                name,
                arguments: truncate(argumentsText(data.arguments), MAX_ARGUMENT_CHARS),
            });
            continue;
        }
        if (event.type === 'tool/result') {
            const message = asRecord(data.message);
            const toolCallId = typeof message?.toolCallId === 'string' ? message.toolCallId : '';
            if (toolCallId)
                outcomeByCallId.set(toolCallId, data.error ? 'error' : 'ok');
        }
    }
    // 结果事件按 callId 回填到对应的调用记录（日志顺序：先 tool/call 后 tool/result）。
    const callEvents = events.filter((event) => event.type === 'tool/call');
    for (let index = 0; index < priorToolCalls.length; index += 1) {
        const entry = priorToolCalls[index];
        if (!entry)
            continue;
        const callId = callEvents[index] ? asRecord(callEvents[index]?.data)?.callId : undefined;
        if (typeof callId === 'string') {
            const outcome = outcomeByCallId.get(callId);
            if (outcome)
                entry.outcome = outcome;
        }
    }
    return {
        at: new Date().toISOString(),
        sessionId: typeof header.id === 'string' ? header.id : String(header.id ?? ''),
        cwd: typeof header.cwd === 'string' ? header.cwd : '',
        agentId: typeof agent.id === 'string' ? agent.id : String(agent.id ?? ''),
        agentKind: header.origin === 'subagent' ? 'subagent' : 'root',
        ...(typeof header.parentSession === 'string' ? { parentSession: header.parentSession } : {}),
        ...(turn !== undefined ? { turn } : {}),
        ...(stash?.step !== undefined ? { step: stash.step } : {}),
        userTexts: (stashedUserTexts.length > 0 ? stashedUserTexts : lastHumanText ? [lastHumanText] : []).map((text) => truncate(text, MAX_TEXT_CHARS)),
        thinking: truncate(thinking.join('\n\n'), MAX_TEXT_CHARS),
        reply: truncate(reply.join('\n\n'), MAX_TEXT_CHARS),
        priorToolCalls,
        call: {
            name: call.name,
            arguments: truncate(argumentsText(call.arguments), MAX_ARGUMENT_CHARS),
        },
    };
}
