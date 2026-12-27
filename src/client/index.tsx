// dsh-team-aspect 浏览器端（client）入口。
//
// 只做三件事：取 React 注入运行时、注册左侧栏入口与页面、安装样式。
// 具体 UI 在 page.tsx / ui.tsx，数据访问在 api.ts，常量与类型在 constants.ts / types.ts。
//
// 为什么要分包再打包：DSH 的客户端入口是单个模块，浏览器侧不解析相对 import，
// 所以源码拆文件、产物由 build.mjs 用 esbuild 合成单个 dist/client/index.js。
//
// React 来路：只有 ModuleLoader 传给 factory 的 `require`，不能写 import。

import { PANEL_ID } from './constants.ts';
import { ManagementPage, SidebarIcon } from './page.tsx';
import { installReact } from './runtime.ts';
import { STYLES } from './styles.ts';
import type { ClientContext } from './types.ts';

window.__ModuleLoader__.load({
  id: PANEL_ID,
  factory(require) {
    installReact(require('react') as typeof import('react'));

    return {
      inject: ['slots'],
      apply(ctx: ClientContext) {
        ctx.effect(() => {
          const style = document.createElement('style');
          style.textContent = STYLES;
          document.head.appendChild(style);
          return () => style.remove();
        }, 'dsh-team-aspect: styles');

        ctx.effect(() => {
          const offPage = ctx.slots.register({ name: 'main', key: PANEL_ID }, ManagementPage);
          const offRow = ctx.slots.register(
            { name: 'sidebar.panellist', id: PANEL_ID, order: 40, label: () => '审查' },
            SidebarIcon,
          );
          return () => {
            offRow?.();
            offPage?.();
          };
        }, 'dsh-team-aspect: sidebar page');
      },
    };
  },
});
