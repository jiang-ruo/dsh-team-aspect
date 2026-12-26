"use strict";
// dsh-team-aspect 浏览器端（client）入口。
//
// 声明了 dsh.client 的包必须导出 "./client"，否则 profile 组装会报错，
// 因此本文件在 Step 2 只保留加载契约，不注册任何 UI。
//
// 后续步骤在此加入：
//   Step 8  左侧栏拦截器管理页（main + sidebar.panellist）
//   Step 9  右侧栏会话审计 tab（sidebarRightTabs）
//   Step 10 会话面板里的会话级拦截组开关（conversation.session.panel.section）
//
// 客户端是独立的打包入口（浏览器侧模块图），不 import 宿主的 constants.ts：
// 产物里会留下相对 import，而浏览器侧不保证能解析跨目录模块。
// 因此这里保留一份局部常量，改动时需与 src/constants.ts 的 PLUGIN_NAME 同步。
/** 客户端模块 id，必须等于 package.json 的包名。 */
const CLIENT_MODULE_ID = 'dsh-team-aspect';
window.__ModuleLoader__.load({
    id: CLIENT_MODULE_ID,
    factory() {
        return {
            apply() { },
        };
    },
});
