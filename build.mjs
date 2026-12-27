// 构建脚本：宿主与客户端都打成单个产物。
//
// 宿主 src/index.ts → dist/index.js：ESM，Node 直接 import。
//   打包后不再有 dist/ 下的一堆相对模块文件，产物即全部代码；Node 解析 ESM 相对
//   路径本来没问题，但单文件更省事，也与生态里同类插件的做法一致。
// 客户端 src/client/index.tsx → dist/client.js：
//   DSH 的客户端入口是**单个模块**（exports["./client"] 指向一个文件，经
//   window.__ModuleLoader__.load 注册），浏览器侧没有相对 import 解析器，所以必须合并。
//
// React 不能用 import 引入：浏览器侧只有 ModuleLoader 传给 factory 的 require。
// 入口里写 `factory(require)`，用参数 require 取 React 再注入 src/client/runtime.ts；
// esbuild 不会把「函数参数上的 require」当成模块解析，产物里它原样保留。
//
// 类型检查不在这里做：用 `pnpm typecheck`（tsc --noEmit）。

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(root, 'dist');

// 先清空 dist：改名/删掉的源码不在旧产物里留尸，dist 永远等于本次构建结果。
fs.rmSync(distDir, { recursive: true, force: true });

// 宿主半部。
await build({
  entryPoints: [path.join(root, 'src/index.ts')],
  outfile: path.join(distDir, 'index.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  charset: 'utf8',
  legalComments: 'none',
  logLevel: 'info',
  banner: { js: '// dsh-team-aspect host —— 由 build.mjs 从 src 构建生成，请勿直接编辑。' },
});

// 客户端半部。iife 自带作用域包裹，不设 globalName：不往全局挂东西。
await build({
  entryPoints: [path.join(root, 'src/client/index.tsx')],
  outfile: path.join(distDir, 'client.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  jsx: 'transform',
  jsxFactory: 'h', // 各文件的组件从 runtime.ts 拿到 h
  charset: 'utf8',
  legalComments: 'none',
  logLevel: 'info',
  banner: { js: '// dsh-team-aspect client —— 由 build.mjs 从 src/client 打包生成，请勿直接编辑。' },
});
