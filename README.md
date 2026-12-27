# dsh-team-aspect

用户自定义的 agent 动作审查框架：用户用自然语言写拦截器，AI 在每次工具调用前判断
该动作是否违反用户意图，命中即拒绝，并把判定过程留痕可查。覆盖主 agent、各类子
agent（含 AgentTeams 成员）。

不做安全/权限策略（那是其他插件的生态位），不预设任何规则：空配置 = 全放行。

## 状态

可用：工具调用闸门、判定输入采集、LLM 判定、判定与上下文落盘、左侧栏审查员管理页
（增删改、启停）。尚无：套（分组启停）、右侧栏会话审计、会话级拦截组。

## 安装

从 GitHub 或 npm 安装（不使用本地 link / file / tarball）：

- 插件管理页 → Add plugin → `github:<owner>/dsh-team-aspect`
- 或 npm 包名：`dsh-team-aspect`

## 结构

```
package.json         清单：host / client 双入口、bundle patch、engines.dsh
cordis.patch.yml     profile 插件名单插入行
tsconfig.json        类型检查（noEmit）
build.mjs            构建：esbuild 把宿主与客户端各打成一个产物
src/constants.ts     跨模块复用的字面量（插件名、日志前缀）
src/index.ts         宿主入口（只做装配）
src/client/          浏览器端：index 入口 / page 页面 / ui 表单零件 / api 取数 / styles 样式
test/                node:test 测试（TS 直接跑，Node 原生类型剥离）
dist/                构建产物（提交进仓库，安装方无需构建）
```

宿主按职责分目录，不塞进单文件：

```
src/reviewers/     审查员数据模型、匹配规则、持久化
src/api/           宿主 HTTP 接口（审查员增删改查）
src/context/       判定输入采集（本轮用户输入 / thinking / 回复 / 已发生调用）
src/judge/         LLM 判定（提示词装配、调用、输出解析、超时）
src/audit/         判定与上下文落盘
src/gate.ts        工具调用闸门决策（tools/pre-execute）
```

两部分都由 `esbuild`（`build.mjs`）打包：

- 宿主：`src/index.ts` → 单个 `dist/index.js`（ESM，Node 直接 import）
- 客户端：`src/client/` 多文件 → 单个 `dist/client.js`

客户端必须打成单文件：DSH 的客户端入口是一个模块，浏览器侧不解析相对 import。
React 不能用 import 引入 —— 浏览器侧只有 ModuleLoader 传给 `factory` 的 `require`，
入口取出后注入 `src/client/runtime.ts`。

`dist/` 必须一起提交，因为从 GitHub / npm 安装时不会执行构建。

## 开发

```
pnpm typecheck   # tsc --noEmit（只做类型检查，不产出）
pnpm build       # node build.mjs（esbuild：宿主 + 客户端）
pnpm test        # node test/smoke.test.ts（Node 原生类型剥离）
pnpm check       # build + test
```
