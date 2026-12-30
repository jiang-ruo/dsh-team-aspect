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
import { SessionReviewerChip } from './composer.tsx';
import { ManagementPage, SidebarIcon } from './page.tsx';
import { SessionRecordsView } from './records.tsx';
import { installPortal, installReact } from './runtime.ts';
import { STYLES } from './styles.ts';
import type { ClientContext } from './types.ts';

window.__ModuleLoader__.load({
  id: PANEL_ID,
  factory(require) {
    installReact(require('react') as typeof import('react'));
    // 浮层要挂到 body，否则带 transform 的祖先会让 fixed 定位跟按钮错位。
    try {
      const reactDom = require('react-dom') as { createPortal?: unknown };
      installPortal(
        typeof reactDom.createPortal === 'function'
          ? (reactDom.createPortal as never)
          : undefined,
      );
    } catch {
      installPortal(undefined);
    }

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

        // 输入区控件：排在权限/计划 chip 组右侧（input.left 的第一个）。
        ctx.effect(() => {
          let off: (() => void) | undefined;
          ctx.slots.inject('conversation.input.left', () => {
            off = ctx.slots.register(
              { name: 'conversation.input.left', id: `${PANEL_ID}:session-review`, order: -10 },
              SessionReviewerChip,
            );
          });
          return () => off?.();
        }, 'dsh-team-aspect: composer chip');

        // 会话上方的「审查」标签页（同 jmemory 的做法）：本会话的审查记录。
        ctx.effect(() => {
          let off: (() => void) | undefined;
          ctx.slots.inject('conversation.view', () => {
            off = ctx.slots.register(
              { name: 'conversation.view', id: `${PANEL_ID}:records`, order: 100, label: '审查' },
              SessionRecordsView,
            );
          });
          return () => off?.();
        }, 'dsh-team-aspect: conversation records');
      },
    };
  },
});
