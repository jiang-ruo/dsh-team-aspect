// 全项目共用的字面量常量。
//
// 只收真正跨模块复用的：插件名同时出现在日志前缀、客户端模块 id、清单与测试断言里，
// 散写一处改动就会漏改另一处。
//
// 一次性使用的字符串（事件名、清单路径、临时测试标记）不在这里，写到用它的地方。

/** 插件名 / npm 包名 / 客户端模块 id，三者必须一致。 */
export const PLUGIN_NAME = 'dsh-team-aspect';

/** 日志前缀，形如 `dsh-team-aspect:`。 */
export const LOG_PREFIX = `${PLUGIN_NAME}:`;
