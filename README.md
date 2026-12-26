# dsh-team-aspect

用户自定义的 agent 动作审查框架：用户用自然语言写拦截器，AI 在每次工具调用前判断
该动作是否违反用户意图，命中即拒绝，并把判定过程留痕可查。覆盖主 agent、各类子
agent（含 AgentTeams 成员）。

不做安全/权限策略（那是其他插件的生态位），不预设任何规则：空配置 = 全放行。

## 状态

Step 1（骨架）完成。当前只注册插件行 + 打一条启动日志，无拦截、无 UI。

## 安装

从 GitHub 或 npm 安装（不使用本地 link / file / tarball）：

- 插件管理页 → Add plugin → `github:<owner>/dsh-team-aspect`
- 或 npm 包名：`dsh-team-aspect`

## 结构

```
package.json         清单：host / client 双入口、bundle patch、engines.dsh
cordis.patch.yml     profile 插件名单插入行
tsconfig.json        类型检查（noEmit）
tsconfig.build.json  构建（tsc 输出到 dist/）
src/constants.ts     跨模块复用的字面量（插件名、日志前缀）
src/index.ts         宿主入口（只做装配）
src/client/index.ts  浏览器入口（当前为空壳）
test/                node:test 测试（TS 直接跑，Node 原生类型剥离）
dist/                构建产物（提交进仓库，安装方无需构建）
```

宿主按职责分目录（Step 2 起逐步填充，不塞进单文件）：

```
src/interceptors/  拦截器与套的数据模型、持久化、触发条件匹配、目标匹配
src/context/       判定输入采集（本轮用户输入 / thinking / 回复 / 已发生调用）
src/judge/         LLM 判定（提示词装配、调用、输出解析、超时）
src/audit/         拦截记录与落盘
src/gate.ts        工具调用闸门（tools/pre-execute）
```

构建用 `tsc`（`tsconfig.build.json`）：`src/` → `dist/`，宿主为原生 ESM。
`dist/` 必须一起提交，因为从 GitHub / npm 安装时不会执行构建。

暂未引入打包器：当前客户端为单文件，`tsc` 即可。Step 8 的 JSX 客户端若需要
打包，届时再评估。

## 开发

```
pnpm typecheck   # tsc --noEmit
pnpm build       # tsc -p tsconfig.build.json → dist/
pnpm test        # node test/smoke.test.ts（Node 原生类型剥离）
pnpm check       # build + test
```
