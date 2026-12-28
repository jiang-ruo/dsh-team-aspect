// 冒烟测试：清单契约 + 审查员模型/接口 + 判定输入采集 + 判定调用 + 落盘路径。
// 不涉及运行中的 DSH。
//
// 测试是「期望值」的来源，所以这里写的是字面量，而不是从 src 里引常量：
// 常量从 src 引会让「常量写错」和「测试跟着错」同时发生，断言就失去意义。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { apply, name } from '../src/index.ts';
import {
  activeReviewers,
  applyGroupMembership,
  describeTargets,
  isReviewerActive,
  isSelectedInSession,
  matchName,
  matchTargets,
  normalizeGroup,
  parseGroupInput,
  parseReviewerInput,
} from '../src/reviewers/model.ts';
import type { AgentIdentity, Group, Reviewer } from '../src/reviewers/model.ts';
import { registerReviewerRoutes, REVIEWERS_PATH } from '../src/api/reviewers.ts';
import { isHumanMessage, readStash, stashPreStep, textOfMessage } from '../src/context/store.ts';
import {
  beginTurn,
  materialOf,
  noteCall,
  noteReasoning,
  noteReply,
  noteResult,
  resetTurn,
} from '../src/context/turn.ts';
import { judgeLogPath } from '../src/audit/judge-log.ts';
import { hasNewTools, parseToolListOutput, reviewerSignature } from '../src/judge/stage-one.ts';
import type { ToolCatalogEntry } from '../src/judge/stage-one.ts';
import { prepareReviewers } from '../src/prepare.ts';
import { bumpEpoch, currentEpoch } from '../src/state-epoch.ts';
import type { SessionState } from '../src/reviewers/store.ts';
import {
  buildReviewPrompt,
  formatBlock,
  mergeReview,
  parseReviewOutput,
  runReview,
} from '../src/judge/stage-two.ts';
import { pickReasoningEffort, resolveReasoningEffort } from '../src/judge/llm.ts';
import type { LlmLike } from '../src/judge/llm.ts';
import { beginCall, callKey, forgetAsk, markDenied, markReviewed, rememberAsk, resetSession } from '../src/judge/pending.ts';
import type { ReviewerFilter } from '../src/reviewers/model.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 本次适配的 DSH 运行版本（与安装的 `@deepseek-ai/dsh` 版本一致）。 */
const RUNNING_DSH = '0.4.0-rc.1';

/** 拆出 `x.y.z[-pre]`，比较用。 */
function parseVersion(text: string): { parts: number[]; pre: string[] } | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(text.trim());
  if (!match) return undefined;
  return {
    parts: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] ? match[4].split('.') : [],
  };
}

/** semver 序：先比 x.y.z，再比预发布标识（无预发布 > 有预发布）。 */
function compareVersion(a: { parts: number[]; pre: string[] }, b: { parts: number[]; pre: string[] }): number {
  for (let index = 0; index < 3; index += 1) {
    const left = a.parts[index] ?? 0;
    const right = b.parts[index] ?? 0;
    if (left !== right) return left < right ? -1 : 1;
  }
  if (a.pre.length === 0 || b.pre.length === 0) {
    if (a.pre.length === b.pre.length) return 0;
    return a.pre.length === 0 ? 1 : -1;
  }
  const length = Math.max(a.pre.length, b.pre.length);
  for (let index = 0; index < length; index += 1) {
    const left = a.pre[index];
    const right = b.pre[index];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    if (left === right) continue;
    const leftNumber = /^\d+$/.test(left);
    const rightNumber = /^\d+$/.test(right);
    if (leftNumber && rightNumber) return Number(left) < Number(right) ? -1 : 1;
    if (leftNumber !== rightNumber) return leftNumber ? -1 : 1;
    return left < right ? -1 : 1;
  }
  return 0;
}

/**
 * 判 `engines.dsh` 是否接受某版本。只实现本插件实际会用到的 `^` 形式：
 * 0.x 锁次版本，其余锁主版本；预发布标识参与比较。
 */
function acceptsDshRange(range: string, version: string): boolean {
  const match = /^\^(.+)$/.exec(range.trim());
  if (!match) throw new Error(`不支持的 engines.dsh 写法：${range}`);
  const base = parseVersion(match[1] ?? '');
  const target = parseVersion(version);
  if (!base || !target) throw new Error(`无法比较的版本：${range} / ${version}`);
  if (compareVersion(target, base) < 0) return false;
  if (base.parts[0] === 0) return target.parts[0] === 0 && target.parts[1] === base.parts[1];
  return target.parts[0] === base.parts[0];
}

interface Manifest {
  name: string;
  main: string;
  exports: Record<string, string>;
  engines: Record<string, string>;
  dsh: {
    bundle: { patch: string };
    client: { platform: string };
  };
}

const manifest = JSON.parse(
  await readFile(path.join(root, 'package.json'), 'utf8'),
) as Manifest;

test('清单声明 host / client 双入口与 bundle patch', () => {
  assert.equal(manifest.name, 'dsh-team-aspect');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.exports['.'], './dist/index.js');
  assert.equal(manifest.exports['./client'], './dist/client.js');
  assert.equal(manifest.exports['./package.json'], './package.json', '用了 exports 就要暴露清单，否则标题/描述回退失效');
  assert.ok(manifest.engines.dsh, 'engines.dsh 缺失');
  // 范围必须接受本次适配的运行版本，并且不能一路放行到下一个破坏性版本。
  assert.equal(acceptsDshRange(manifest.engines.dsh as string, RUNNING_DSH), true, `engines.dsh 不接受运行版本 ${RUNNING_DSH}`);
  assert.equal(acceptsDshRange(manifest.engines.dsh as string, '0.5.0'), false, 'engines.dsh 不该接受 0.5.0');
  assert.equal(acceptsDshRange(manifest.engines.dsh as string, '0.3.0'), false, 'engines.dsh 不该接受 0.3.0');
});

test('cordis patch 插入了本插件行', async () => {
  const text = await readFile(path.join(root, 'cordis.patch.yml'), 'utf8');
  assert.match(text, /id:\s*dsh-team-aspect/);
  assert.match(text, /name:\s*'dsh-team-aspect'/);
});

test('client 入口注册左侧栏页面与图标', async () => {
  const text = await readFile(path.join(root, 'src/client/index.tsx'), 'utf8');
  assert.match(text, /__ModuleLoader__\.load\(/);
  assert.match(text, /id:\s*PANEL_ID/);
  assert.ok(text.includes("name: 'main'"), '缺少 main 页面注册');
  assert.ok(text.includes("name: 'sidebar.panellist'"), '缺少左侧栏入口注册');

  const constants = await readFile(path.join(root, 'src/client/constants.ts'), 'utf8');
  assert.ok(constants.includes(`'${manifest.name}'`), '客户端面板 id 的取值应与包名一致');
});

test('client 产物不向全局作用域泄漏声明', async () => {
  // 这些 bundle 以经典脚本在全局作用域执行：顶层 const/function 会与其它插件撞名
  // 并直接抛错，从而导致 "loaded without registering ... via __ModuleLoader__.load"。
  const target = path.join(root, manifest.exports['./client'] as string);
  const text = await readFile(target, 'utf8').catch(() => undefined);
  if (text === undefined) return; // 未构建时跳过
  const leaked = text.split('\n').filter((line) => /^(const|let|var|function|class)\s/.test(line));
  assert.deepEqual(leaked, [], `顶层声明会撞车：${leaked.join(' | ')}`);
});

test('apply 注册 pre-step 与 pre-execute，并挂上审查员接口', () => {
  assert.equal(name, 'dsh-team-aspect');
  const lines: string[] = [];
  const registered: string[] = [];
  const routes: string[] = [];

  apply({
    logger: { info: (message: string) => lines.push(message), warn: () => {} },
    llm: {
      async *stream() {
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
    },
    webServer: {
      register(route) {
        routes.push(route.path);
        return undefined;
      },
    },
    effect(fn) {
      fn();
    },
    on: (event) => {
      registered.push(event);
      return () => {};
    },
  });

  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? '', /host applied/);
  assert.deepEqual(registered, ['agent/pre-step', 'tools/pre-execute', 'llm/stream', 'tools/result']);
  assert.deepEqual(routes, [REVIEWERS_PATH]);
});

test('审查员输入校验：名称/目的/判定条件必填，工具审查提示词可空', () => {
  const bad = parseReviewerInput({ name: '', purpose: 'x', criteria: 'y', toolPrompt: 'z' });
  assert.equal(bad.ok, false);

  const noToolPrompt = parseReviewerInput({ name: 'n', purpose: 'p', criteria: 'c' });
  assert.equal(noToolPrompt.ok, true, '工具审查提示词可空（＝所有工具）');
  if (noToolPrompt.ok) assert.equal(noToolPrompt.value.toolPrompt, '');

  const ok = parseReviewerInput({
    name: '日志守卫',
    purpose: '不要动旧日志',
    criteria: '删除 .log 文件算违反',
    toolPrompt: '会写文件或执行命令的工具',
  });
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.deepEqual(ok.value.targets, []);
  assert.equal(ok.value.enabled, false); // 默认不启用

  // 「所有」是默认值，不落盘成条目
  const withAll = parseReviewerInput({
    name: 'n',
    purpose: 'p',
    criteria: 'c',
    toolPrompt: 't',
    targets: [{ kind: 'all' }, { kind: 'root' }],
  });
  assert.equal(withAll.ok, true);
  if (withAll.ok) assert.deepEqual(withAll.value.targets, [{ kind: 'root' }]);
});

test('名字匹配是纯子串，忽略大小写，不做通配或正则', () => {
  assert.equal(matchName('review', 'agent-teams:t1:reviewer-a'), true);
  assert.equal(matchName('REVIEW', 'agent-teams:t1:reviewer-a'), true);
  assert.equal(matchName('reviewer-*', 'agent-teams:t1:reviewer-a'), false);
  assert.equal(matchName('/reviewer-[ab]$/', 'agent-teams:t1:reviewer-a'), false);
  assert.equal(matchName('tester', 'agent-teams:t1:reviewer-a'), false);
});

test('目标范围是集合：任一条目命中即可，描述类条目查阶段一的纳入结论', () => {
  const root: AgentIdentity = { kind: 'root', id: 'root-1' };
  const member: AgentIdentity = { kind: 'subagent', id: 's-1', label: 'agent-teams:t1:tester' };

  assert.equal(matchTargets([], root), true);
  assert.equal(matchTargets([{ kind: 'root' }, { kind: 'name', pattern: 'tester' }], root), true);
  assert.equal(matchTargets([{ kind: 'root' }, { kind: 'name', pattern: 'tester' }], member), true);
  assert.equal(matchTargets([{ kind: 'root' }], member), false);
  assert.equal(matchTargets([{ kind: 'subagents' }], member), true);

  // 提示词型：结论来自阶段一缓存，纳入才算命中；没有结论当不命中
  const describeOnly = [{ kind: 'describe' as const, text: '负责写测试的成员' }];
  assert.equal(matchTargets(describeOnly, member), false, '还没判过 → 不命中');
  assert.equal(matchTargets(describeOnly, member, { 's-1': true }), true);
  assert.equal(matchTargets(describeOnly, member, { 's-1': false }), false);

  assert.equal(
    describeTargets([{ kind: 'root' }, { kind: 'name', pattern: 'tester' }]),
    '主会话 + 指定成员：tester',
  );
});

/** 阶段一产物：给这些审查员各准备一份含 pwsh 的工具清单。 */
const filterFor = (...ids: string[]): ReviewerFilter => ({
  toolLists: new Map(ids.map((id) => [id, ['pwsh']] as const)),
  memberVerdicts: new Map(),
});

const CATALOG: ToolCatalogEntry[] = [
  { name: 'pwsh', description: '执行 PowerShell 命令' },
  { name: 'read', description: '读取文件' },
  { name: 'write', description: '写入文件' },
];

const stageOneReviewer = (over: Partial<Reviewer> = {}): Reviewer => ({
  id: 'r1',
  name: '命令守卫',
  purpose: '不许执行危险命令',
  criteria: '删除或越界写入算违反',
  toolPrompt: '会执行命令或写文件的工具',
  targets: [],
  enabled: true,  ...over,
});

/** 只会回答「挑 pwsh」的假模型。 */
function toolListLlm(picked = '["pwsh"]'): LlmLike {
  return {
    async *stream() {
      yield { type: 'text-delta', index: 0, text: `{"tools":${picked}}` };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
}

const emptyState = (): SessionState => ({ reviewers: {}, members: {} });



test('配置版本号：写配置后递增，用于失效「本轮已准备」', () => {
  const before = currentEpoch();
  bumpEpoch();
  assert.equal(currentEpoch(), before + 1);
});

test('阶段一：清单解析只保留存在的工具名', () => {
  const available = new Set(['pwsh', 'read']);
  assert.deepEqual(parseToolListOutput('{"tools":["pwsh","ghost","pwsh"]}', available), ['pwsh']);
  assert.deepEqual(parseToolListOutput('```json\n{"tools":["read"]}\n```', available), ['read']);
  assert.equal(parseToolListOutput('not json', available), undefined);
});

test('阶段一：只看「出现没见过的工具名」才重算，删工具不算', () => {
  assert.equal(hasNewTools(['pwsh', 'read'], CATALOG.slice(0, 2)), false, '同一批工具不算新增');
  assert.equal(hasNewTools(['pwsh', 'read', 'write'], CATALOG.slice(0, 2)), false, '删掉工具不触发重算');
  assert.equal(hasNewTools(['pwsh', 'read'], CATALOG), true, '出现 write 这样的新工具才重算');
  // 同名工具删了再加：名字以前见过 → 不算新
  assert.equal(hasNewTools(['pwsh', 'read', 'write'], CATALOG), false);
});

test('阶段一：审查员签名只对实质字段变化敏感，改名不算', () => {
  assert.equal(reviewerSignature(stageOneReviewer()), reviewerSignature(stageOneReviewer({ name: '改名了' })));
  assert.notEqual(
    reviewerSignature(stageOneReviewer()),
    reviewerSignature(stageOneReviewer({ toolPrompt: '只看只读查询' })),
  );
});

test('阶段一：比集合不比数量——数量相同但换了工具也要重算', async () => {
  let calls = 0;
  const llm: LlmLike = {
    async *stream() {
      calls += 1;
      yield { type: 'text-delta', index: 0, text: '{"tools":["pwsh"]}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const base = {
    llm,
    route: { provider: 'p', model: 'm' },
    reviewers: [stageOneReviewer()],
    bootId: 'boot-1',
  };

  const first = await prepareReviewers({ ...base, catalog: CATALOG, state: emptyState(), turn: 1 });
  assert.equal(calls, 1);

  // 数量一样（3 个），但换掉了一个工具名 → 出现「没见过」的名字，必须重算
  const swapped = [
    { name: 'pwsh', description: '执行命令' },
    { name: 'read', description: '读文件' },
    { name: 'write_other', description: '另一个写工具' },
  ];
  const second = await prepareReviewers({ ...base, catalog: swapped, generation: 2, state: first.state, turn: 2 });
  assert.equal(calls, 2, '数量没变但内容变了也要重算');
  assert.equal(second.events[0]?.reason, 'new-tools');
});

test('阶段一：首次生成 → 复用 → 新工具出现才重算', async () => {
  let calls = 0;
  const llm: LlmLike = {
    async *stream() {
      calls += 1;
      yield { type: 'text-delta', index: 0, text: '{"tools":["pwsh"]}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const base = { llm, route: { provider: 'p', model: 'm' }, reviewers: [stageOneReviewer()] };

  const first = await prepareReviewers({ ...base, bootId: 'boot-1', catalog: CATALOG, generation: 1, state: emptyState() });
  assert.equal(calls, 1);
  assert.equal(first.changed, true);
  assert.deepEqual(first.toolLists.get('r1'), ['pwsh']);
  assert.equal(first.state.reviewers.r1?.status, 'ok');
  assert.equal(first.state.reviewers.r1?.preparedGeneration, 1);
  assert.equal(first.events[0]?.reason, 'new');

  const second = await prepareReviewers({ ...base, bootId: 'boot-1', catalog: CATALOG, generation: 1, state: first.state });
  assert.equal(calls, 1, '没新增工具就复用');
  assert.equal(second.changed, false);

  const removed = await prepareReviewers({ ...base, bootId: 'boot-1', catalog: CATALOG.slice(0, 2), generation: 1, state: first.state });
  assert.equal(calls, 1, '删工具不重算');
  assert.equal(removed.changed, false);

  const added = await prepareReviewers({
    ...base,
    bootId: 'boot-1',
    catalog: [...CATALOG, { name: 'delete', description: '删除文件' }],
    generation: 2,
    state: first.state,
  });
  assert.equal(calls, 2);
  assert.equal(added.events[0]?.reason, 'new-tools');
});

test('阶段一：失败后要「再走过十轮」才重试', async () => {
  let calls = 0;
  const llm: LlmLike = {
    async *stream() {
      calls += 1;
      throw new Error('provider down');
    },
  };
  const base = {
    llm,
    route: { provider: 'p', model: 'm' },
    reviewers: [stageOneReviewer()],
    catalog: CATALOG,
    generation: 1,
  };

  const first = await prepareReviewers({ ...base, bootId: 'boot-1', state: emptyState(), turn: 1 });
  assert.equal(first.state.reviewers.r1?.status, 'failed');
  assert.equal(first.toolLists.size, 0, '失败的审查员不参与判定');
  assert.equal(first.events[0]?.kind, 'failure');

  // 第 5 轮：还没到十轮，不重试
  const early = await prepareReviewers({ ...base, bootId: 'boot-1', state: first.state, turn: 5 });
  assert.equal(calls, 1, '未满十轮不重试');
  assert.equal(early.changed, false);

  // 第 11 轮：满十轮，重试
  const retry = await prepareReviewers({ ...base, bootId: 'boot-1', state: first.state, turn: 11 });
  assert.equal(calls, 2, '满十轮后重试');
  assert.equal(retry.events[0]?.reason, 'retry');
});

test('阶段一：换一次装载（会话下次激活）也重试失败项', async () => {
  let calls = 0;
  const llm: LlmLike = {
    async *stream() {
      calls += 1;
      throw new Error('provider down');
    },
  };
  const base = {
    llm,
    route: { provider: 'p', model: 'm' },
    reviewers: [stageOneReviewer()],
    catalog: CATALOG,
    generation: 1,
  };

  const first = await prepareReviewers({ ...base, bootId: 'boot-1', state: emptyState(), turn: 3 });
  assert.equal(first.state.reviewers.r1?.status, 'failed');

  // 同一次装载、下一轮：还没到十轮，不重试
  const sameBoot = await prepareReviewers({ ...base, bootId: 'boot-1', state: first.state, turn: 4 });
  assert.equal(calls, 1);
  assert.equal(sameBoot.changed, false);

  // 重新装载（bootId 变了）＝ 会话下次激活 → 重试一次
  const nextBoot = await prepareReviewers({ ...base, bootId: 'boot-2', state: first.state, turn: 4 });
  assert.equal(calls, 2);
  assert.equal(nextBoot.events[0]?.reason, 'retry');
});

test('阶段一：模型返回空清单按失败处理', async () => {
  const result = await prepareReviewers({
    llm: {
      async *stream() {
        yield { type: 'text-delta', index: 0, text: '{"tools":[]}' };
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
    },
    route: { provider: 'p', model: 'm' },
    reviewers: [stageOneReviewer()],
    bootId: 'boot-1',
    catalog: CATALOG,
    generation: 1,
    state: emptyState(),
  });
  assert.equal(result.state.reviewers.r1?.status, 'failed');
  assert.equal(result.toolLists.size, 0, '空清单不产出工具清单');
});

test('阶段一：提示词型目标的成员纳入只判一次并缓存', async () => {
  let calls = 0;
  const llm: LlmLike = {
    async *stream() {
      calls += 1;
      yield { type: 'text-delta', index: 0, text: '{"tools":["pwsh"],"include":true}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const reviewer = stageOneReviewer({ targets: [{ kind: 'describe', text: '负责写测试的成员' }] });
  const base = {
    llm,
    route: { provider: 'p', model: 'm' },
    reviewers: [reviewer],
    catalog: CATALOG,
    generation: 1,
    identity: { kind: 'subagent' as const, id: 'child-1', label: 'agent-teams:t1:tester' },
  };

  const first = await prepareReviewers({ ...base, bootId: 'boot-1', state: emptyState() });
  assert.equal(calls, 2, '一次生成清单 + 一次判成员');
  assert.equal(first.memberVerdicts.get('r1')?.['child-1'], true);
  assert.ok(first.events.some((event) => event.kind === 'member-verdict'));

  const again = await prepareReviewers({ ...base, bootId: 'boot-1', state: first.state });
  assert.equal(calls, 2, '同一成员不重复判');
  assert.equal(again.changed, false);
});

test('阶段一：还没有工具集 → 什么都不做；下一轮工具集出现即自然重算', async () => {
  let calls = 0;
  const llm: LlmLike = {
    async *stream() {
      calls += 1;
      yield { type: 'text-delta', index: 0, text: '{"tools":["pwsh"]}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const base = {
    llm,
    route: { provider: 'p', model: 'm' },
    reviewers: [stageOneReviewer()],
    bootId: 'boot-1',
  };

  const noTools = await prepareReviewers({ ...base, catalog: [], state: emptyState(), turn: 1 });
  assert.equal(calls, 0, '没有工具集不该请求模型');
  assert.equal(noTools.changed, false);
  assert.equal(noTools.state.reviewers.r1, undefined, '不写失败，什么都不留');

  // 下一轮工具集出现了（条目数 0 → N） → 自然触发重算
  const withTools = await prepareReviewers({
    ...base,
    catalog: CATALOG,
    generation: 1,
    state: noTools.state,
    turn: 2,
  });
  assert.equal(calls, 1);
  assert.equal(withTools.state.reviewers.r1?.status, 'ok');
  assert.deepEqual(withTools.toolLists.get('r1'), ['pwsh']);
});

test('阶段一：工具审查提示词为空 → 所有工具都要审，且不问模型', async () => {
  let calls = 0;
  const llm: LlmLike = {
    async *stream() {
      calls += 1;
      throw new Error('不该被调用');
    },
  };

  const result = await prepareReviewers({
    llm,
    route: { provider: 'p', model: 'm' },
    reviewers: [stageOneReviewer({ toolPrompt: '' })],
    bootId: 'boot-1',
    catalog: CATALOG,
    generation: 1,
    state: emptyState(),
  });

  assert.equal(calls, 0, '空提示词不该请求模型');
  assert.deepEqual(result.toolLists.get('r1'), ['pwsh', 'read', 'write']);
  assert.equal(result.state.reviewers.r1?.status, 'ok');
});

test('阶段一：成员纳入判不出来 → 不纳入并标记失败，十轮后再试', async () => {
  let calls = 0;
  const llm: LlmLike = {
    async *stream() {
      calls += 1;
      throw new Error('provider down');
    },
  };
  const reviewer = stageOneReviewer({ targets: [{ kind: 'describe', text: '负责写测试的成员' }] });
  const base = {
    llm,
    route: { provider: 'p', model: 'm' },
    reviewers: [reviewer],
    catalog: CATALOG,
    generation: 1,
    identity: { kind: 'subagent' as const, id: 'child-1', label: 'tester' },
  };

  const first = await prepareReviewers({ ...base, bootId: 'boot-1', state: emptyState(), turn: 1 });
  const verdict = first.state.members.r1?.['child-1'];
  assert.equal(verdict?.status, 'failed');
  assert.equal(verdict?.include, false);
  assert.equal(first.memberVerdicts.get('r1')?.['child-1'], false, '判不出来按不纳入');

  const early = await prepareReviewers({ ...base, bootId: 'boot-1', state: first.state, turn: 6 });
  assert.equal(calls, 2, '未满十轮不重试（首次两次都失败）');
  assert.equal(early.state.members.r1?.['child-1']?.status, 'failed');

  await prepareReviewers({ ...base, bootId: 'boot-1', state: early.state, turn: 12 });
  assert.ok(calls >= 4, '满十轮后再判一次');
});

test('阶段一：提示词型目标对主会话也要判一次', async () => {
  let calls = 0;
  const llm: LlmLike = {
    async *stream() {
      calls += 1;
      yield { type: 'text-delta', index: 0, text: '{"tools":["pwsh"],"include":false}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const reviewer = stageOneReviewer({ targets: [{ kind: 'describe', text: '只审测试成员，不审主会话' }] });

  const result = await prepareReviewers({
    llm,
    route: { provider: 'p', model: 'm' },
    reviewers: [reviewer],
    bootId: 'boot-1',
    catalog: CATALOG,
    generation: 1,
    state: emptyState(),
    identity: { kind: 'root', id: 'root-1' },
  });

  assert.equal(calls, 2, '主会话也要单独判一次');
  assert.equal(result.state.members.r1?.['root-1']?.status, 'ok');
  assert.equal(result.state.members.r1?.['root-1']?.include, false);
  assert.equal(result.memberVerdicts.get('r1')?.['root-1'], false, '模型说不审主会话 → 不纳入');
});

test('审查员命中：会话生效 + 工具清单 + 目标三者都满足', () => {
  const reviewer: Reviewer = {
    id: 'r1',
    name: '日志守卫',
    purpose: '不要动旧日志',
    criteria: '删除 .log 算违反',
    toolPrompt: '会执行命令或写文件的工具',
    targets: [{ kind: 'all' }],
    enabled: true,  };
  const call = { name: 'pwsh', arguments: { command: 'Get-ChildItem' } };
  const root: AgentIdentity = { kind: 'root', id: 'root-1' };

  assert.equal(activeReviewers([reviewer], call, root, [], undefined, filterFor('r1')).length, 1);
  assert.equal(
    activeReviewers([{ ...reviewer, enabled: false }], call, root, [], undefined, filterFor('r1')).length,
    0,
  );
  assert.equal(
    activeReviewers([{ ...reviewer, targets: [{ kind: 'subagents' }] }], call, root, [], undefined, filterFor('r1'))
      .length,
    0,
  );
  // 工具不在阶段一清单里 → 不命中
  assert.equal(activeReviewers([reviewer], { name: 'read' }, root, [], undefined, filterFor('r1')).length, 0);
  // 还没准备过（没有清单） → 不参与判定
  assert.equal(activeReviewers([reviewer], call, root).length, 0);
});

test('审查组：组停用时组内成员整体失效，未分组独立生效', () => {
  const group: Group = { id: 'g1', name: '写文件前必审', enabled: false };
  const inGroup: Reviewer = {
    id: 'r1',
    name: '日志守卫',
    purpose: 'p',
    criteria: 'c',
    toolPrompt: '任意工具',
    targets: [],
    groupId: 'g1',
    enabled: true,  };
  const { groupId: _dropped, ...rest } = inGroup;
  const standalone: Reviewer = rest;

  assert.equal(isReviewerActive(inGroup, [{ ...group, enabled: true }]), true);
  assert.equal(isReviewerActive(inGroup, [group]), false, '组停用 → 成员不生效');
  assert.equal(isReviewerActive(inGroup, []), true, '组被删 → 按未分组处理');
  assert.equal(isReviewerActive(standalone, [group]), true, '未分组不受组影响');
  assert.equal(isReviewerActive({ ...inGroup, enabled: false }, [{ ...group, enabled: true }]), false);
});

test('审查组：activeReviewers 过滤掉停用组的成员', () => {
  const group: Group = { id: 'g1', name: '组A', enabled: false };
  const reviewer: Reviewer = {
    id: 'r1',
    name: '日志守卫',
    purpose: 'p',
    criteria: 'c',
    toolPrompt: '会执行命令或写文件的工具',
    targets: [],
    groupId: 'g1',
    enabled: true,  };
  const call = { name: 'pwsh', arguments: {} };
  const rootIdentity: AgentIdentity = { kind: 'root', id: 'root-1' };

  assert.equal(activeReviewers([reviewer], call, rootIdentity, [group], undefined, filterFor('r1')).length, 0);
  assert.equal(
    activeReviewers([reviewer], call, rootIdentity, [{ ...group, enabled: true }], undefined, filterFor('r1'))
      .length,
    1,
  );
});

test('组拉人：选中的移入本组，取消的移出，别的组不受影响', () => {
  const make = (id: string, groupId?: string): Reviewer => ({
    id,
    name: id,
    purpose: 'p',
    criteria: 'c',
    toolPrompt: '任意工具',
    targets: [],
    ...(groupId ? { groupId } : {}),
    enabled: true,  });

  const before = [make('a'), make('b', 'g1'), make('c', 'g2')];
  const result = applyGroupMembership(before, 'g1', ['a']);

  assert.equal(result.changed, true);
  assert.equal(result.reviewers[0]?.groupId, 'g1', 'a 被拉进 g1');
  assert.equal('groupId' in (result.reviewers[1] ?? {}), false, 'b 被移出 g1');
  assert.equal(result.reviewers[2]?.groupId, 'g2', 'c 仍属 g2');

  // 再按同样选择跑一次：没有变化
  const steady = applyGroupMembership(result.reviewers, 'g1', ['a']);
  assert.equal(steady.changed, false);
});

test('会话级选择：审查组与审查员可混选，未设置的会话全部生效', () => {
  const make = (id: string, groupId?: string): Reviewer => ({
    id,
    name: id,
    purpose: 'p',
    criteria: 'c',
    toolPrompt: '会执行命令或写文件的工具',
    targets: [],
    ...(groupId ? { groupId } : {}),
    enabled: true,  });

  const inGroup1 = make('r1', 'g1');
  const inGroup2 = make('r2', 'g2');
  const standalone = make('r3');

  // 没设置 → 全部选中
  assert.equal(isSelectedInSession(inGroup1, undefined), true);
  assert.equal(isSelectedInSession(standalone, undefined), true);

  // 选「组 1 + 审查员 3」：组 1 的成员与 r3 生效，组 2 的不生效
  const selection = { groupIds: ['g1'], reviewerIds: ['r3'], excludedReviewerIds: [] };
  assert.equal(isSelectedInSession(inGroup1, selection), true);
  assert.equal(isSelectedInSession(inGroup2, selection), false);
  assert.equal(isSelectedInSession(standalone, selection), true);

  // 组仍启用，但组内某个成员被单独关掉
  const withExclusion = { groupIds: ['g1'], reviewerIds: [], excludedReviewerIds: ['r1'] };
  assert.equal(isSelectedInSession(inGroup1, withExclusion), false, '被排除的成员不生效');

  // 闸门层面同样生效
  const rootIdentity: AgentIdentity = { kind: 'root', id: 'root-1' };
  const matched = activeReviewers(
    [inGroup1, inGroup2, standalone],
    { name: 'pwsh' },
    rootIdentity,
    [],
    selection,
    filterFor('r1', 'r2', 'r3'),
  );
  assert.deepEqual(matched.map((entry) => entry.reviewer.id), ['r1', 'r3']);
});

test('排除优先于单个选中：同时出现时按排除处理', () => {
  const reviewer: Reviewer = {
    id: 'r1',
    name: 'r1',
    purpose: 'p',
    criteria: 'c',
    toolPrompt: '任意工具',
    targets: [],
    groupId: 'g1',
    enabled: true,  };
  assert.equal(
    isSelectedInSession(reviewer, { groupIds: [], reviewerIds: ['r1'], excludedReviewerIds: ['r1'] }),
    false,
  );
});

test('会话选择优先于全局开关：全局停用的审查员在会话里勾上就生效', () => {
  const reviewer: Reviewer = {
    id: 'r1',
    name: 'r1',
    purpose: 'p',
    criteria: 'c',
    toolPrompt: '会执行命令或写文件的工具',
    targets: [],
    enabled: false,  };
  const rootIdentity: AgentIdentity = { kind: 'root', id: 'root-1' };
  const selection = { groupIds: [], reviewerIds: ['r1'], excludedReviewerIds: [] };

  assert.equal(
    activeReviewers([reviewer], { name: 'pwsh' }, rootIdentity, [], selection, filterFor('r1')).length,
    1,
  );
  assert.equal(
    activeReviewers([reviewer], { name: 'pwsh' }, rootIdentity, [], undefined, filterFor('r1')).length,
    0,
    '无会话设置时仍按全局停用',
  );
});

test('审查组输入校验与归一化：组名必填、默认不启用', () => {  assert.equal(parseGroupInput({ name: '' }).ok, false);
  assert.equal(parseGroupInput('nope').ok, false);

  const ok = parseGroupInput({ name: ' 组A ' });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.name, '组A');
    assert.equal(ok.value.enabled, false);
  }

  assert.equal(normalizeGroup({ name: 'x' }), undefined, '缺 id 的组记录丢弃');
  assert.equal(normalizeGroup({ id: 'g1', name: '组A' })?.enabled, false, '磁盘缺 enabled 按停用');
});

test('审查员接口：GET 返回列表，POST 未知 action 报 400', async () => {
  interface Captured {
    handler: ((req: unknown, res: unknown) => Promise<void> | void) | undefined;
    kind: string | undefined;
    auth: string | undefined;
  }
  const captured: Captured = { handler: undefined, kind: undefined, auth: undefined };
  registerReviewerRoutes({
    register(route) {
      captured.handler = route.handler as Captured['handler'];
      captured.kind = route.kind;
      captured.auth = route.auth;
      return undefined;
    },
  });
  assert.equal(typeof captured.handler, 'function');
  // 真实 WebRoute 的 kind 必填、auth 取 WebAuthPolicy 的合法值。
  assert.equal(captured.kind, 'exact');
  assert.equal(captured.auth, 'required');

  const respond = async (method: string, body?: string): Promise<{ status: number; json: unknown }> => {
    let status = 0;
    let payload = '';
    const listeners = new Map<string, (arg?: unknown) => void>();
    const req = {
      method,
      on(event: string, listener: (arg?: unknown) => void) {
        listeners.set(event, listener);
      },
    };
    const res = {
      writeHead(code: number) {
        status = code;
      },
      end(text?: string) {
        payload = text ?? '';
      },
    };
    const done = captured.handler!(req, res) as Promise<void>;
    if (body !== undefined) listeners.get('data')?.(body);
    listeners.get('end')?.();
    await done;
    return { status, json: payload ? JSON.parse(payload) : undefined };
  };

  const listed = await respond('GET');
  assert.equal(listed.status, 200);
  assert.ok(Array.isArray((listed.json as { reviewers: unknown }).reviewers));

  const badAction = await respond('POST', JSON.stringify({ action: 'nope' }));
  assert.equal(badAction.status, 400);
});

test('审查员接口返回可释放句柄（重载不留重复路由）', () => {
  let disposed = 0;
  const off = registerReviewerRoutes({
    register() {
      return () => {
        disposed += 1;
      };
    },
  });
  assert.equal(typeof off, 'function');
  off();
  assert.equal(disposed, 1);
});

test('审计记录与该会话的其它文件同目录', () => {
  assert.equal(
    judgeLogPath('s 1'),
    path.join(os.homedir(), '.dsh', 'dsh-team-aspect', 'sessions', 's_1', 'records.jsonl'),
  );
});

test('本轮缓冲：换轮清空，同轮累积；结果能回填', () => {
  resetTurn('s-turn');
  beginTurn('s-turn', 3, ['把旧日志删掉']);
  noteReasoning('s-turn', '用户在要求清理');
  noteReply('s-turn', '我先看看目录');
  noteCall('s-turn', { callId: 'c1', name: 'pwsh', arguments: '{"command":"Get-ChildItem"}' });
  noteResult('s-turn', 'c1', 'ok');

  const material = materialOf('s-turn');
  assert.deepEqual(material.userTexts, ['把旧日志删掉']);
  assert.match(material.thinking, /要求清理/);
  assert.match(material.reply, /先看看目录/);
  assert.equal(material.calls[0]?.outcome, 'ok');

  // 同一轮继续追加用户消息不重复
  beginTurn('s-turn', 3, ['把旧日志删掉', '再删一个']);
  assert.deepEqual(materialOf('s-turn').userTexts, ['把旧日志删掉', '再删一个']);

  // 换轮：整体清空
  beginTurn('s-turn', 4, ['新的一轮']);
  const fresh = materialOf('s-turn');
  assert.deepEqual(fresh.userTexts, ['新的一轮']);
  assert.equal(fresh.thinking, '');
  assert.equal(fresh.calls.length, 0);
  resetTurn('s-turn');
});

test('判定提示词带上本轮材料，且不截断', () => {
  const longArgs = 'x'.repeat(5000);
  const longThinking = '思考'.repeat(1500);
  const { user } = buildReviewPrompt(
    SUBJECTS,
    { name: 'pwsh', arguments: longArgs },
    {
      material: {
        userTexts: ['把旧日志删掉'],
        thinking: longThinking,
        reply: '我先看看目录',
        calls: [{ name: 'read', arguments: '{"path":"a"}', outcome: 'ok' }],
      },
    },
  );

  assert.match(user, /本轮用户输入/);
  assert.match(user, /把旧日志删掉/);
  assert.match(user, /要求清理|思考思考/);
  assert.match(user, /助手本轮已对用户说的话/);
  assert.match(user, /本 turn 已发生的工具调用/);
  assert.match(user, /read \[ok\]/);
  assert.equal(user.includes(longArgs), true, '入参原样发，不截断');
  assert.equal(user.includes(longThinking), true, '思考原样发，不截断');
});

const SUBJECTS = [
  { id: 'r1', purpose: '不要动旧日志', criteria: '删除 .log 算违反' },
  { id: 'r2', purpose: '不许写工作区外', criteria: '路径越界算违反' },
];

const CALL = { name: 'pwsh', arguments: '{"command":"Remove-Item old.log"}' };

test('阶段二：提示词一次带上全部审查员，输出三态逐条结论', () => {
  const { system, user } = buildReviewPrompt(SUBJECTS, CALL);
  assert.match(system, /审查判定器/);
  assert.match(user, /共 2 位/);
  assert.match(user, /reviewerId：r1/);
  assert.match(user, /reviewerId：r2/);
  assert.match(user, /UNTRUSTED/);
  assert.match(user, /"verdict":"allow\|deny\|ask"/);
  assert.match(user, /2 条结论/);

  const review = buildReviewPrompt(SUBJECTS, CALL, {
    mode: 'review',
    previousAskNames: ['日志守卫'],
  });
  assert.match(review.user, /这是复审/);
  assert.match(review.user, /"verdict":"allow\|deny"/);
});

test('阶段二：解析逐条结论，未知 reviewerId 丢弃，复审里 ask 降为 deny', () => {
  const ok = parseReviewOutput(
    '{"results":[{"reviewerId":"r1","verdict":"deny","reason":"删 .log"},{"reviewerId":"r2","verdict":"allow","reason":""},{"reviewerId":"zz","verdict":"deny","reason":"x"}]}',
    SUBJECTS,
  );
  assert.equal(ok?.length, 2);
  assert.equal(ok?.[0]?.verdict, 'deny');

  assert.equal(
    parseReviewOutput('{"results":[{"reviewerId":"r1","verdict":"deny","reason":""}]}', SUBJECTS),
    undefined,
  );
  assert.equal(
    parseReviewOutput('{"results":[{"reviewerId":"r1","verdict":"ask","reason":"可疑"}]}', SUBJECTS, 'review')?.[0]
      ?.verdict,
    'deny',
  );
  assert.equal(
    parseReviewOutput('```json\n{"results":[{"reviewerId":"r1","verdict":"allow","reason":""}]}\n```', SUBJECTS)?.[0]
      ?.verdict,
    'allow',
  );
});

test('阶段二：合并取最严 deny > ask > allow，缺失按 allow', () => {
  assert.equal(
    mergeReview(SUBJECTS, [
      { reviewerId: 'r1', verdict: 'allow', reason: '' },
      { reviewerId: 'r2', verdict: 'ask', reason: '可疑' },
    ]).verdict,
    'ask',
  );
  assert.equal(
    mergeReview(SUBJECTS, [
      { reviewerId: 'r1', verdict: 'ask', reason: '可疑' },
      { reviewerId: 'r2', verdict: 'deny', reason: '越界' },
    ]).verdict,
    'deny',
  );
  const all = mergeReview(SUBJECTS, [{ reviewerId: 'r1', verdict: 'allow', reason: '' }]);
  assert.equal(all.verdict, 'allow');
  assert.deepEqual(all.blocking, []);
});

test('阶段二：拦截文案先声明授权，再按编号列理由；ask 追加解释指引', () => {
  const deny = formatBlock(
    SUBJECTS,
    [
      { reviewerId: 'r1', verdict: 'deny', reason: '第一条理由。' },
      { reviewerId: 'r1', verdict: 'deny', reason: '第二条理由。' },
    ],
    'deny',
  );
  assert.match(deny, /该审查员由用户显式授权启用/);
  assert.match(deny, /1\. 第一条理由。/);
  assert.match(deny, /2\. 第二条理由。/);

  const ask = formatBlock(SUBJECTS, [{ reviewerId: 'r1', verdict: 'ask', reason: '可疑。' }], 'ask');
  assert.match(ask, /可解释通过/);
  assert.match(ask, /一次解释机会/);
});

test('阶段二：一次请求判完，正常返回解析为 deny', async () => {
  let requests = 0;
  const llm: LlmLike = {
    async *stream() {
      requests += 1;
      yield { type: 'text-delta', index: 0, text: '{"results":[{"reviewerId":"r1","verdict":"deny",' };
      yield { type: 'text-delta', index: 0, text: '"reason":"要删日志"},{"reviewerId":"r2","verdict":"allow","reason":""}]}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const result = await runReview({
    llm,
    route: { provider: 'p', model: 'm' },
    subjects: SUBJECTS,
    call: CALL,
    timeoutMs: 2000,
  });
  assert.equal(requests, 1, '两位审查员只发一次请求');
  assert.equal(result.status, 'ok');
  assert.equal(mergeReview(SUBJECTS, result.results ?? []).verdict, 'deny');
});

test('阶段二：超时与异常都收敛成状态，不向上抛', async () => {
  const slow: LlmLike = {
    async *stream(options) {
      while (!options.signal?.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        yield { type: 'text-delta', index: 0, text: '' };
      }
    },
  };
  const timeout = await runReview({
    llm: slow,
    route: { provider: 'p', model: 'm' },
    subjects: SUBJECTS,
    call: CALL,
    timeoutMs: 30,
  });
  assert.equal(timeout.status, 'timeout');

  const broken: LlmLike = {
    async *stream() {
      throw new Error('provider down');
    },
  };
  const failed = await runReview({
    llm: broken,
    route: { provider: 'p', model: 'm' },
    subjects: SUBJECTS,
    call: CALL,
    timeoutMs: 2000,
  });
  assert.equal(failed.status, 'error');
  assert.match(failed.error ?? '', /provider down/);
});

test('「同一次调用」：参数规范化后一致才算同一次，非紧邻则作废', () => {
  const a = callKey({ agentId: 'ag', tool: 'pwsh', argumentsText: '{"b":2,"a":1}', turn: 3 });
  const b = callKey({ agentId: 'ag', tool: 'pwsh', argumentsText: '{"a":1,"b":2}', turn: 3 });
  assert.equal(a, b, '键顺序不同应视为同一次调用');

  resetSession('s1');
  beginCall('s1', a);
  rememberAsk('s1', a, ['日志守卫']);

  // 紧邻重试 → 拿到 ask，进入复审
  const retry = beginCall('s1', b);
  assert.equal(retry.dead, false);
  assert.deepEqual(retry.ask?.names, ['日志守卫']);

  // 复审没通过 → 判死
  markReviewed('s1', a);
  markDenied('s1', a);
  const third = beginCall('s1', a);
  assert.equal(third.dead, true);

  // 中间插入别的调用 → ask 作废
  resetSession('s2');
  beginCall('s2', a);
  rememberAsk('s2', a, ['日志守卫']);
  beginCall('s2', callKey({ agentId: 'ag', tool: 'read', argumentsText: '{"p":"x"}', turn: 3 }));
  assert.equal(beginCall('s2', a).ask, undefined, '非紧邻不再进复审');
});

test('复审放行后清掉 ask', () => {
  resetSession('s3');
  const key = callKey({ agentId: 'ag', tool: 'pwsh', argumentsText: '{}', turn: 1 });
  beginCall('s3', key);
  rememberAsk('s3', key, ['日志守卫']);
  forgetAsk('s3');
  assert.equal(beginCall('s3', key).ask, undefined);
});

test('reasoning effort 选择：优先关闭档，其次最低档，都没有则不指定', () => {
  assert.equal(pickReasoningEffort([{ id: 'low' }, { id: 'high' }, { id: 'off' }]), 'off');
  assert.equal(pickReasoningEffort([{ id: 'minimal' }, { id: 'none' }]), 'none');
  assert.equal(pickReasoningEffort([{ id: 'fast', name: '快速（不思考）' }, { id: 'deep' }]), 'fast');
  assert.equal(pickReasoningEffort([{ id: 'low' }, { id: 'high' }, { id: 'max' }]), 'low');
  assert.equal(pickReasoningEffort([]), undefined);
  assert.equal(pickReasoningEffort(undefined), undefined);
});

test('reasoning effort 解析走适配器元数据', async () => {
  const asked: string[] = [];
  const llm: LlmLike = {
    async *stream() {
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
    async resolveModelInfo(provider, model) {
      asked.push(`${provider}/${model}`);
      return { reasoning: { efforts: [{ id: 'low' }, { id: 'off' }] } };
    },
  };
  assert.equal(await resolveReasoningEffort(llm, { provider: 'p', model: 'm' }), 'off');
  assert.deepEqual(asked, ['p/m'], '元数据要按会话的 provider/model 查');
});

test('没有可用档位时不指定 reasoningEffort', async () => {
  let received: { reasoningEffort?: string } = {};
  const llm: LlmLike = {
    async *stream(options) {
      received = options;
      yield { type: 'text-delta', index: 0, text: '{"results":[{"reviewerId":"r1","verdict":"allow","reason":""}]}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
    async resolveModelInfo(provider, model) {
      assert.equal(`${provider}/${model}`, 'p/m', '元数据要按会话的 provider/model 查');
      return {};
    },
  };
  const result = await runReview({
    llm,
    route: { provider: 'p', model: 'm' },
    subjects: SUBJECTS,
    call: CALL,
    timeoutMs: 2000,
  });
  assert.equal(result.status, 'ok');
  assert.equal('reasoningEffort' in received, false);
});
