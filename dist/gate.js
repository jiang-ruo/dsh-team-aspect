// 工具调用闸门（供 src/index.ts 装配）。
//
// Step 2 只做「能拦」的最小验证：一个写死的测试拦截器，工具是 pwsh 且参数里
// 出现标记串时返回 deny。标记串存在的意义是——只有显式带标记的调用会被拒，
// 日常命令完全不受影响，插件装上也不会把作者自己锁死。
//
// 这里是临时实现：Step 5 会被用户定义的拦截器（触发条件 + 目标范围）+ Step 4 的
// LLM 判定取代，届时整段测试规则连同 STEP2_RULE 一起删除。
import { LOG_PREFIX } from "./constants.js";
/** 临时测试规则：Step 5 随测试规则一起删除。 */
const STEP2_RULE = { tool: 'pwsh', marker: 'dsh-team-aspect:test-deny' };
/** 把 exec 的参数拍平成可做子串匹配的文本。 */
function argumentsText(value) {
    if (typeof value === 'string')
        return value;
    try {
        return JSON.stringify(value ?? '');
    }
    catch {
        return String(value);
    }
}
/** 命中则给出拒绝决策，未命中返回 undefined。 */
export function evaluateStep2Rule(exec) {
    if (exec.name !== STEP2_RULE.tool)
        return undefined;
    if (!argumentsText(exec.arguments).includes(STEP2_RULE.marker))
        return undefined;
    return {
        kind: 'deny',
        reason: '被审计拦截：该拦截器由用户显式授权启用（用途：闸门连通性验证），' +
            `命中条件：工具 ${STEP2_RULE.tool} 的参数包含标记串 ${STEP2_RULE.marker}。`,
    };
}
/**
 * 注册 tools/pre-execute 监听器。`prepend: true` 保证本闸门先于其它监听器执行。
 * 返回取消注册的函数（由 cordis 管理生命周期，通常无需手动调用）。
 */
export function registerGate(ctx) {
    return ctx.on('tools/pre-execute', async (exec, next) => {
        const decision = evaluateStep2Rule(exec);
        if (decision) {
            ctx.logger.warn(`${LOG_PREFIX} denied ${exec.name} (${exec.callId ?? 'no-call-id'})`);
            return decision;
        }
        return next();
    }, { prepend: true });
}
