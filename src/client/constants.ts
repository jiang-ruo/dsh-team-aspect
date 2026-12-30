// 客户端常量。
//
// 客户端是独立的模块图（浏览器侧），不 import 宿主的 src/constants.ts：
// 产物里会留下相对 import，浏览器侧不保证能解析跨目录模块。所以这里保留一份，
// 改动时需与 src/constants.ts 的 PLUGIN_NAME 同步。

/** 面板 / 侧栏行的唯一 id，等于插件包名。 */
export const PANEL_ID = 'dsh-team-aspect';

/** 审查员接口路径。 */
export const API = '/plugins/dsh-team-aspect/reviewers';

/** 审查记录接口路径。 */
export const RECORDS_API = '/plugins/dsh-team-aspect/records';
