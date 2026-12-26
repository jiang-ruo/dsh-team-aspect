// 本轮输入的暂存。
//
// 时序问题：`agent/pre-step` 触发时，本轮的用户消息**还没有写进会话日志**
// （`dsh-agent-loop/src/agent.ts:299` 触发 pre-step，`:449` 才 append user/message）。
// 而闸门 `tools/pre-execute` 在之后运行，此时日志里仍可能读不到"用户最后一句话"。
// 所以在 pre-step 时把 payload.messages 暂存下来，闸门直接取。
//
// 存储方式：按 Agent 对象（不是 id）存 WeakMap，agent 被回收时自动释放。
// 参考 DSH 自带的 dsh-redo 也是这么做的。
const stash = new WeakMap();
/** 从消息内容里抽出纯文本（只认 text 块，忽略 reasoning/image/file 等）。 */
export function textOfMessage(message) {
    if (!message || typeof message !== 'object')
        return '';
    const content = message.content;
    if (!Array.isArray(content))
        return '';
    const parts = [];
    for (const block of content) {
        if (!block || typeof block !== 'object')
            continue;
        const { type, text } = block;
        if (type === 'text' && typeof text === 'string')
            parts.push(text);
    }
    return parts.join('\n').trim();
}
/** 是否真人输入（`source.kind === 'user'`），排除文件变更通知等注入内容。 */
export function isHumanMessage(message) {
    if (!message || typeof message !== 'object')
        return false;
    const source = message.source;
    return Boolean(source && typeof source === 'object' && source.kind === 'user');
}
/** 记录一次 pre-step（供 index.ts 的事件监听器调用）。 */
export function stashPreStep(agent, payload) {
    const userTexts = (payload.messages ?? [])
        .filter(isHumanMessage)
        .map(textOfMessage)
        .filter((text) => text.length > 0);
    stash.set(agent, { turn: payload.turn, step: payload.step, userTexts });
}
/** 取回该 agent 最近一次 pre-step 的暂存。 */
export function readStash(agent) {
    if (!agent)
        return undefined;
    return stash.get(agent);
}
