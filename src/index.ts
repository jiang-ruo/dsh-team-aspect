// dsh-team-aspect 宿主端（host）入口。
//
// 本文件只做装配：声明插件名、依赖的 cordis 服务，把各模块接到 ctx 上。
// 具体能力分散在 src/ 下各目录，避免入口膨胀：
//   interceptors/  拦截器与套的数据模型、持久化、触发条件匹配、目标匹配
//   context/       判定输入采集（本轮用户输入、thinking、回复、已发生调用）
//   judge/         LLM 判定（提示词装配、调用、输出解析、超时）
//   audit/         拦截记录与落盘
//   gate.ts        工具调用闸门（tools/pre-execute）
//   client/        浏览器端（Step 8 起填充）
//
// Step 2 状态：闸门已接入，规则是写死的测试规则（见 gate.ts）。

import { LOG_PREFIX, PLUGIN_NAME } from './constants.ts';
import { registerGate } from './gate.ts';
import type { GateContext } from './gate.ts';

export const name = PLUGIN_NAME;

/** 需要 tools 服务就绪后再装监听器。 */
export const inject = ['tools'];

/** Step 2 只用到 logger 与事件注册；后续按需扩展为真实的 cordis 服务类型。 */
export type HostContext = GateContext;

export function apply(ctx: HostContext): void {
  registerGate(ctx);
  ctx.logger.info(`${LOG_PREFIX} host applied (step 2 gate)`);
}
