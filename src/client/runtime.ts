// React 运行时注入。
//
// 浏览器侧只有 ModuleLoader 传给 factory 的 `require`，没有可解析的 import，
// 所以 React 由入口取出后注入到这里，其余模块通过 getReact()/h 使用。
//
// 这样拆分文件后依然只有一个 self-contained 产物；esbuild 也不会把
// 「函数参数上的 require」当成模块解析。

import type * as ReactNS from 'react';
import type { ReactElement, ReactNode } from 'react';

export type ReactApi = typeof ReactNS;

let react: ReactApi | undefined;
/** react-dom 的 createPortal；宿主没提供时退化为就地渲染。 */
let createPortalFn: ((node: ReactNode, container: Element) => ReactElement) | undefined;

/** 由入口调用一次。 */
export function installReact(api: ReactApi): void {
  react = api;
}

/** 由入口调用一次；拿不到 react-dom 时不调用，portal 会退化为就地渲染。 */
export function installPortal(fn: ((node: ReactNode, container: Element) => ReactElement) | undefined): void {
  createPortalFn = fn;
}

/**
 * 把浮层挂到 document.body。
 * 目的：`position: fixed` 一旦遇到带 transform/filter 的祖先，坐标基准会变成那个祖先，
 * 面板就会跟按钮错位。挂到 body 后始终相对视口定位。
 */
export function portal(node: ReactNode): ReactNode {
  if (!createPortalFn) return node;
  try {
    return createPortalFn(node, document.body);
  } catch {
    return node;
  }
}

/** 取 React；未注入时直接报错（说明入口没走 installReact）。 */
export function getReact(): ReactApi {
  if (!react) throw new Error('dsh-team-aspect: React 尚未注入');
  return react;
}

/** JSX 工厂：各 .tsx 文件通过它渲染。 */
export function h(type: unknown, props?: unknown, ...children: unknown[]): ReactElement {
  const api = getReact();
  return (api.createElement as (...args: unknown[]) => ReactElement)(
    type,
    props,
    ...children,
  );
}
