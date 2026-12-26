"use strict";
// dsh-team-aspect 浏览器端（client）入口。
//
// 声明了 dsh.client 的包必须导出 "./client"，否则 profile 组装会报错，
// 因此本文件在 Step 1 只保留加载契约，不注册任何 UI。
//
// 后续步骤在此加入：
//   Step 8  左侧栏拦截器管理页（main + sidebar.panellist）
//   Step 9  右侧栏会话审计 tab（sidebarRightTabs）
//   Step 10 会话面板里的会话级拦截组开关（conversation.session.panel.section）
window.__ModuleLoader__.load({
    id: 'dsh-team-aspect',
    factory() {
        return {
            apply() { },
        };
    },
});
