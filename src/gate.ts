// 工具调用闸门的决策逻辑（Step 2 的临时测试规则）。
//
// Step 2 只做「能拦」的最小验证：工具是 pwsh 且参数里出现标记串时返回 deny。
// 标记串存在的意义是——只有显式带标记的调用会被拒，日常命令完全不受影响，
// 插件装上也不会把作者自己锁死。
//
// 这里是临时实现：Step 5 会被用户定义的拦截器（触发条件 + 目标范围）+ Step 4 的
// LLM 判定取代，届时整段测试规则连同 STEP2_RULE 一起删除。

/** 闸门看到的调用信息（DSH 传入的 exec 的最小子集）。 */
export interface ToolCall {
  name: string;
  arguments?: unknown;
  callId?: string;
  agent?: unknown;
}

/** tools/pre-execute 的决策类型。 */
export type PreToolDecision =
  | { kind: 'allow' }
  | { kind: 'deny'; reason: string }
  | { kind: 'cancel' }
  | { kind: 'ask'; reason?: string };

/** 临时测试规则：Step 5 随测试规则一起删除。 */
const STEP2_RULE = { tool: 'pwsh', marker: 'dsh-team-aspect:test-deny' } as const;

/**
 * 与上面测试规则配套的拦截器定义（Step 5 起来自用户配置）：
 * 它既是触发条件，也是判定器要判"是否违反"的标准。
 */
export const STEP2_INTERCEPTOR = {
  id: 'step2-test-gate',
  name: '闸门连通性验证',
  purpose: '验证审查闸门是否生效',
  criteria: `当 pwsh 命令参数包含标记串 ${STEP2_RULE.marker} 时应拒绝`,
} as const;

/** 把 exec 的参数拍平成可做子串匹配的文本。 */
function argumentsText(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value ?? '');
  } catch {
    return String(value);
  }
}

/** 命中则给出拒绝决策，未命中返回 undefined。 */
export function evaluateStep2Rule(exec: ToolCall): PreToolDecision | undefined {
  if (exec.name !== STEP2_RULE.tool) return undefined;
  if (!argumentsText(exec.arguments).includes(STEP2_RULE.marker)) return undefined;

  return {
    kind: 'deny',
    reason:
      '被审计拦截：该拦截器由用户显式授权启用（用途：闸门连通性验证），' +
      `命中条件：工具 ${STEP2_RULE.tool} 的参数包含标记串 ${STEP2_RULE.marker}。`,
  };
}
