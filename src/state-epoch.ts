// 配置版本号：只在内存里，进程内单调递增。
//
// 用途：用户在任何时候改了审查配置（启用/禁用审查员、改组、改本会话选择），
// 阶段一都要重新准备一次——哪怕当前这一轮已经准备过了。
// 每次写配置 +1，闸门与 pre-step 拿它对「本会话本轮已准备」的记忆做失效判断。

let epoch = 0;

export function currentEpoch(): number {
  return epoch;
}

export function bumpEpoch(): void {
  epoch += 1;
}
