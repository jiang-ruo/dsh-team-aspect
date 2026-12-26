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
// Step 1 只验证骨架：插件能装进 profile、能启动、能打一条日志。

export const name = 'dsh-team-aspect';

/** Step 1 只用到 logger；后续按需扩展为真实的 cordis 服务类型。 */
export interface HostContext {
  logger: {
    info(message: string): void;
  };
}

export function apply(ctx: HostContext): void {
  ctx.logger.info('dsh-team-aspect: host applied (step 1 skeleton)');
}
