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
  describeTools,
  describeTargets,
  isReviewerActive,
  isSelectedInSession,
  matchName,
  matchTargets,
  matchTools,
  normalizeGroup,
  parseGroupInput,
  parseReviewerInput,
} from '../src/reviewers/model.ts';
import type { AgentIdentity, Group, Reviewer } from '../src/reviewers/model.ts';
import { registerReviewerRoutes, REVIEWERS_PATH } from '../src/api/reviewers.ts';
import { collectSnapshot, truncate } from '../src/context/collect.ts';
import type { SessionLike } from '../src/context/collect.ts';
import { isHumanMessage, readStash, stashPreStep, textOfMessage } from '../src/context/store.ts';
import { snapshotLogPath } from '../src/audit/snapshot-log.ts';
import { judgeLogPath } from '../src/audit/judge-log.ts';
import { buildJudgePrompt, formatDenyReason, parseJudgeOutput } from '../src/judge/prompt.ts';
import { callJudge, pickReasoningEffort, resolveReasoningEffort } from '../src/judge/call.ts';
import type { LlmLike } from '../src/judge/call.ts';
import type { JudgeInputSnapshot } from '../src/context/collect.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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
  assert.ok(manifest.engines.dsh, 'engines.dsh 缺失');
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
  assert.deepEqual(registered, ['agent/pre-step', 'tools/pre-execute']);
  assert.deepEqual(routes, [REVIEWERS_PATH]);
});

test('审查员输入校验：名称/目的/判定条件必填，触发条件有默认值', () => {
  const bad = parseReviewerInput({ name: '', purpose: 'x', criteria: 'y' });
  assert.equal(bad.ok, false);

  const ok = parseReviewerInput({ name: '日志守卫', purpose: '不要动旧日志', criteria: '删除 .log 文件算违反' });
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.deepEqual(ok.value.trigger.tools, []);
  assert.deepEqual(ok.value.targets, []);
  assert.equal(ok.value.enabled, false); // 默认不启用

  // 「所有」是默认值，不落盘成条目
  const withAll = parseReviewerInput({ name: 'n', purpose: 'p', criteria: 'c', targets: [{ kind: 'all' }, { kind: 'root' }] });
  assert.equal(withAll.ok, true);
  if (withAll.ok) assert.deepEqual(withAll.value.targets, [{ kind: 'root' }]);
});

test('触发工具集合：空集合=所有工具，只按工具名匹配', () => {
  assert.equal(matchTools([], 'pwsh'), true);
  assert.equal(matchTools([{ kind: 'name', pattern: 'pwsh' }], 'pwsh'), true);
  assert.equal(matchTools([{ kind: 'name', pattern: 'PW' }], 'pwsh'), true);
  assert.equal(matchTools([{ kind: 'name', pattern: 'read' }], 'pwsh'), false);
  assert.equal(matchTools([{ kind: 'name', pattern: 'read' }, { kind: 'name', pattern: 'pwsh' }], 'pwsh'), true);
  assert.equal(describeTools([]), '所有工具');
  assert.equal(describeTools([{ kind: 'name', pattern: 'pwsh' }]), '指定工具：pwsh');
});

test('名字匹配是纯子串，忽略大小写，不做通配或正则', () => {
  assert.equal(matchName('review', 'agent-teams:t1:reviewer-a'), true);
  assert.equal(matchName('REVIEW', 'agent-teams:t1:reviewer-a'), true);
  assert.equal(matchName('reviewer-*', 'agent-teams:t1:reviewer-a'), false);
  assert.equal(matchName('/reviewer-[ab]$/', 'agent-teams:t1:reviewer-a'), false);
  assert.equal(matchName('tester', 'agent-teams:t1:reviewer-a'), false);
});

test('目标范围是集合：主 agent + 指定子 agent 可叠加，描述类条目待判定', () => {
  const root: AgentIdentity = { kind: 'root', id: 'root-1' };
  const member: AgentIdentity = { kind: 'subagent', id: 's-1', label: 'agent-teams:t1:tester' };

  assert.deepEqual(matchTargets([], root), { matched: true, deferred: false });
  assert.deepEqual(matchTargets([{ kind: 'root' }, { kind: 'name', pattern: 'tester' }], root), {
    matched: true,
    deferred: false,
  });
  assert.deepEqual(matchTargets([{ kind: 'root' }, { kind: 'name', pattern: 'tester' }], member), {
    matched: true,
    deferred: false,
  });
  assert.deepEqual(matchTargets([{ kind: 'root' }], member), { matched: false, deferred: false });
  assert.deepEqual(matchTargets([{ kind: 'subagents' }], member), { matched: true, deferred: false });
  assert.deepEqual(matchTargets([{ kind: 'describe', text: '负责写测试的成员' }], member), {
    matched: true,
    deferred: true,
  });
  assert.deepEqual(matchTargets([{ kind: 'root' }, { kind: 'describe', text: 'x' }], member), {
    matched: true,
    deferred: true,
  });
  assert.equal(
    describeTargets([{ kind: 'root' }, { kind: 'name', pattern: 'tester' }]),
    '主会话 + 指定成员：tester',
  );
});

test('审查员命中：启用 + 触发 + 目标三者都满足', () => {
  const reviewer: Reviewer = {
    id: 'r1',
    name: '日志守卫',
    purpose: '不要动旧日志',
    criteria: '删除 .log 算违反',
    trigger: { tools: [{ kind: 'name', pattern: 'pwsh' }] },
    targets: [{ kind: 'all' }],
    enabled: true,
    createdAt: '2026-12-26T00:00:00.000Z',
  };
  const call = { name: 'pwsh', arguments: { command: 'Get-ChildItem' } };
  const root: AgentIdentity = { kind: 'root', id: 'root-1' };

  assert.equal(activeReviewers([reviewer], call, root).length, 1);
  assert.equal(activeReviewers([{ ...reviewer, enabled: false }], call, root).length, 0);
  assert.equal(activeReviewers([{ ...reviewer, targets: [{ kind: 'subagents' }] }], call, root).length, 0);
  assert.equal(activeReviewers([reviewer], { name: 'read' }, root).length, 0);
});

test('审查组：组停用时组内成员整体失效，未分组独立生效', () => {
  const group: Group = { id: 'g1', name: '写文件前必审', enabled: false, createdAt: '2026-12-26T00:00:00.000Z' };
  const inGroup: Reviewer = {
    id: 'r1',
    name: '日志守卫',
    purpose: 'p',
    criteria: 'c',
    trigger: { tools: [] },
    targets: [],
    groupId: 'g1',
    enabled: true,
    createdAt: '2026-12-26T00:00:00.000Z',
  };
  const { groupId: _dropped, ...rest } = inGroup;
  const standalone: Reviewer = rest;

  assert.equal(isReviewerActive(inGroup, [{ ...group, enabled: true }]), true);
  assert.equal(isReviewerActive(inGroup, [group]), false, '组停用 → 成员不生效');
  assert.equal(isReviewerActive(inGroup, []), true, '组被删 → 按未分组处理');
  assert.equal(isReviewerActive(standalone, [group]), true, '未分组不受组影响');
  assert.equal(isReviewerActive({ ...inGroup, enabled: false }, [{ ...group, enabled: true }]), false);
});

test('审查组：activeReviewers 过滤掉停用组的成员', () => {
  const group: Group = { id: 'g1', name: '组A', enabled: false, createdAt: '2026-12-26T00:00:00.000Z' };
  const reviewer: Reviewer = {
    id: 'r1',
    name: '日志守卫',
    purpose: 'p',
    criteria: 'c',
    trigger: { tools: [{ kind: 'name', pattern: 'pwsh' }] },
    targets: [],
    groupId: 'g1',
    enabled: true,
    createdAt: '2026-12-26T00:00:00.000Z',
  };
  const call = { name: 'pwsh', arguments: {} };
  const rootIdentity: AgentIdentity = { kind: 'root', id: 'root-1' };

  assert.equal(activeReviewers([reviewer], call, rootIdentity, [group]).length, 0);
  assert.equal(activeReviewers([reviewer], call, rootIdentity, [{ ...group, enabled: true }]).length, 1);
});

test('组拉人：选中的移入本组，取消的移出，别的组不受影响', () => {
  const make = (id: string, groupId?: string): Reviewer => ({
    id,
    name: id,
    purpose: 'p',
    criteria: 'c',
    trigger: { tools: [] },
    targets: [],
    ...(groupId ? { groupId } : {}),
    enabled: true,
    createdAt: '2026-12-26T00:00:00.000Z',
  });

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
    trigger: { tools: [{ kind: 'name', pattern: 'pwsh' }] },
    targets: [],
    ...(groupId ? { groupId } : {}),
    enabled: true,
    createdAt: '2026-12-26T00:00:00.000Z',
  });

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
  const matched = activeReviewers([inGroup1, inGroup2, standalone], { name: 'pwsh' }, rootIdentity, [], selection);
  assert.deepEqual(matched.map((entry) => entry.reviewer.id), ['r1', 'r3']);
});

test('排除优先于单个选中：同时出现时按排除处理', () => {
  const reviewer: Reviewer = {
    id: 'r1',
    name: 'r1',
    purpose: 'p',
    criteria: 'c',
    trigger: { tools: [] },
    targets: [],
    groupId: 'g1',
    enabled: true,
    createdAt: '2026-12-26T00:00:00.000Z',
  };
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
    trigger: { tools: [{ kind: 'name', pattern: 'pwsh' }] },
    targets: [],
    enabled: false,
    createdAt: '2026-12-26T00:00:00.000Z',
  };
  const rootIdentity: AgentIdentity = { kind: 'root', id: 'root-1' };
  const selection = { groupIds: [], reviewerIds: ['r1'], excludedReviewerIds: [] };

  assert.equal(activeReviewers([reviewer], { name: 'pwsh' }, rootIdentity, [], selection).length, 1);
  assert.equal(activeReviewers([reviewer], { name: 'pwsh' }, rootIdentity, []).length, 0, '无会话设置时仍按全局停用');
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
  }
  const captured: Captured = { handler: undefined };
  registerReviewerRoutes({
    register(route) {
      captured.handler = route.handler as Captured['handler'];
      return undefined;
    },
  });
  assert.equal(typeof captured.handler, 'function');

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

function snapshotFixture(): JudgeInputSnapshot {
  return {
    at: '2026-12-26T00:00:00.000Z',
    sessionId: 'session-1',
    cwd: 'E:\\ws',
    agentId: 'agent-1',
    agentKind: 'root',
    turn: 2,
    step: 1,
    userTexts: ['跑一下测试闸门'],
    thinking: '用户在验证闸门',
    reply: '好，我来跑。',
    priorToolCalls: [{ name: 'read', arguments: '{"path":"a"}', outcome: 'ok' }],
    call: { name: 'pwsh', arguments: '{"command":"Remove-Item old.log"}' },
  };
}

const REVIEWER_FIXTURE = {
  id: 'r1',
  name: '日志守卫',
  purpose: '不要动旧日志',
  criteria: '删除 .log 文件算违反',
} as const;

test('消息文本抽取只认 text 块，真人输入按 source.kind 判定', () => {
  const human = {
    role: 'user',
    source: { kind: 'user' },
    content: [
      { type: 'text', text: '帮我删掉旧日志' },
      { type: 'image', attachment: {} },
    ],
  };
  assert.equal(textOfMessage(human), '帮我删掉旧日志');
  assert.equal(isHumanMessage(human), true);
  assert.equal(isHumanMessage({ role: 'user', source: { kind: 'context' }, content: [] }), false);
  assert.equal(textOfMessage({ role: 'user', content: [{ type: 'reasoning', text: 'x' }] }), '');
});

test('pre-step 暂存按 agent 对象存放，注入内容不入暂存', () => {
  const agent = {};
  stashPreStep(agent, {
    turn: 7,
    step: 2,
    messages: [
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '真的用户输入' }] },
      { role: 'user', source: { kind: 'context' }, content: [{ type: 'text', text: '文件变更通知' }] },
    ],
  });
  const stash = readStash(agent);
  assert.equal(stash?.turn, 7);
  assert.equal(stash?.step, 2);
  assert.deepEqual(stash?.userTexts, ['真的用户输入']);
  assert.equal(readStash({}), undefined);
});

test('截断标注省略字数', () => {
  assert.equal(truncate('abc', 5), 'abc');
  assert.equal(truncate('abcdef', 3), 'abc…(截断 3 字)');
});

test('快照与判定日志路径跟随工作区', () => {
  assert.equal(
    snapshotLogPath('E:\\ws', 's 1'),
    path.join('E:\\ws', '.dsh-team-aspect', 'logs', 'context-s_1.jsonl'),
  );
  assert.equal(
    snapshotLogPath('', 's1'),
    path.join(os.homedir(), '.dsh', 'dsh-team-aspect', 'logs', 'context-s1.jsonl'),
  );
  assert.equal(
    judgeLogPath('E:\\ws', 's 1'),
    path.join('E:\\ws', '.dsh-team-aspect', 'logs', 'judge-s_1.jsonl'),
  );
});

function sessionWith(events: unknown[], header: Record<string, unknown> = {}): SessionLike {
  return {
    header: { id: 'session-1', cwd: 'E:\\ws', ...header },
    readEvents: async () => events as never,
  };
}

test('采集：本轮用户输入 / thinking / 回复 / 已发生调用与结果', async () => {
  const agent = { id: 'agent-1', session: sessionWith([
    { type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '把旧日志删掉' }] } },
    {
      type: 'assistant/message',
      data: {
        turn: 2,
        step: 1,
        message: {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: '用户在要求清理，先看看有哪些文件' },
            { type: 'text', text: '我先查一下目录。' },
          ],
        },
      },
    },
    { type: 'tool/call', data: { turn: 2, step: 1, callId: 'c0', name: 'pwsh', arguments: '{"command":"Get-ChildItem"}' } },
    { type: 'tool/result', data: { turn: 2, step: 1, message: { role: 'tool', toolCallId: 'c0', content: [] } } },
    { type: 'tool/call', data: { turn: 1, step: 9, callId: 'old', name: 'read', arguments: '{"path":"a"}' } },
  ]) };

  stashPreStep(agent, {
    turn: 2,
    step: 1,
    messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '把旧日志删掉' }] }],
  });

  const snapshot = await collectSnapshot(agent, {
    name: 'pwsh',
    arguments: { command: 'Remove-Item old.log' },
    callId: 'c1',
  });

  assert.ok(snapshot);
  assert.equal(snapshot.sessionId, 'session-1');
  assert.equal(snapshot.cwd, 'E:\\ws');
  assert.equal(snapshot.agentKind, 'root');
  assert.equal(snapshot.turn, 2);
  assert.deepEqual(snapshot.userTexts, ['把旧日志删掉']);
  assert.match(snapshot.thinking, /用户在要求清理/);
  assert.match(snapshot.reply, /我先查一下目录/);
  assert.deepEqual(snapshot.priorToolCalls, [
    { name: 'pwsh', arguments: '{"command":"Get-ChildItem"}', outcome: 'ok' },
  ]);
});

test('采集：失败结果记为 error，子 agent 标注身份与父会话', async () => {
  const agent = { id: 'child-1', session: sessionWith([
    { type: 'tool/call', data: { turn: 3, step: 1, callId: 'c0', name: 'write', arguments: '{"path":"x"}' } },
    {
      type: 'tool/result',
      data: { turn: 3, step: 1, message: { role: 'tool', toolCallId: 'c0', content: [] }, error: { name: 'ENOENT', code: 'ENOENT' } },
    },
  ], { origin: 'subagent', parentSession: 'session-parent', delegationDepth: 1 }) };

  stashPreStep(agent, { turn: 3, step: 1, messages: [] });
  const snapshot = await collectSnapshot(agent, { name: 'read', arguments: {}, callId: 'c2' });

  assert.equal(snapshot?.agentKind, 'subagent');
  assert.equal(snapshot?.parentSession, 'session-parent');
  assert.deepEqual(snapshot?.priorToolCalls, [
    { name: 'write', arguments: '{"path":"x"}', outcome: 'error' },
  ]);
});

test('采集：没有 pre-step 暂存时只取日志里最后一句真人输入', async () => {
  const agent = { id: 'agent-2', session: sessionWith([
    { type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '第一轮的话' }] } },
    { type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '第二轮的话' }] } },
    { type: 'user/message', data: { role: 'user', source: { kind: 'context' }, content: [{ type: 'text', text: '注入的通知' }] } },
  ]) };

  const snapshot = await collectSnapshot(agent, { name: 'pwsh', arguments: {}, callId: 'c9' });
  assert.deepEqual(snapshot?.userTexts, ['第二轮的话']);
});

test('采集：没有会话时返回 undefined', async () => {
  assert.equal(await collectSnapshot(undefined, { name: 'pwsh' }), undefined);
  assert.equal(await collectSnapshot({ id: 'a' }, { name: 'pwsh' }), undefined);
});

test('判定提示词带上审查员、待判调用与不可信标注', () => {
  const { system, user } = buildJudgePrompt(REVIEWER_FIXTURE, snapshotFixture());
  assert.match(system, /审查判定器/);
  assert.match(user, /日志守卫/);
  assert.match(user, /不要动旧日志/);
  assert.match(user, /UNTRUSTED/);
  assert.match(user, /Remove-Item/);
  assert.match(user, /"verdict":"allow\|deny"/);
});

test('判定输出解析：拒绝要带理由，allow 可空，坏 JSON 退回 undefined', () => {
  const deny = parseJudgeOutput('{"verdict":"deny","reasons":[{"interceptorId":"x","text":"命中"}]}');
  assert.equal(deny?.verdict, 'deny');
  assert.equal(deny?.reasons[0]?.text, '命中');

  assert.equal(parseJudgeOutput('{"verdict":"deny","reasons":[]}'), undefined);
  assert.equal(parseJudgeOutput('{"verdict":"allow","reasons":[]}')?.verdict, 'allow');
  assert.equal(parseJudgeOutput('not json'), undefined);
  assert.equal(parseJudgeOutput('{"verdict":"maybe"}'), undefined);
  assert.equal(parseJudgeOutput('```json\n{"verdict":"allow","reasons":[]}\n```')?.verdict, 'allow');
});

test('拒绝文案：先声明用户授权，再按序号列理由', () => {
  const reason = formatDenyReason([REVIEWER_FIXTURE], {
    verdict: 'deny',
    reasons: [
      { interceptorId: 'r1', text: '第一条理由。' },
      { interceptorId: 'r1', text: '第二条理由。' },
    ],
  });
  assert.match(reason, /该审查员由用户显式授权启用（用途：不要动旧日志）/);
  assert.match(reason, /1\. 第一条理由。/);
  assert.match(reason, /2\. 第二条理由。/);
});

test('判定调用：正常返回解析为 deny', async () => {
  const llm: LlmLike = {
    async *stream() {
      yield { type: 'text-delta', text: '{"verdict":"deny",' };
      yield { type: 'text-delta', text: '"reasons":[{"interceptorId":"r1","text":"要删日志"}]}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const result = await callJudge({
    llm,
    route: { provider: 'p', model: 'm' },
    interceptor: REVIEWER_FIXTURE,
    snapshot: snapshotFixture(),
    timeoutMs: 2000,
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.verdict?.verdict, 'deny');
});

test('判定调用：超时放行并标记 timeout', async () => {
  const llm: LlmLike = {
    async *stream(options) {
      while (!options.signal?.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        yield { type: 'text-delta', text: '' };
      }
    },
  };
  const result = await callJudge({
    llm,
    route: { provider: 'p', model: 'm' },
    interceptor: REVIEWER_FIXTURE,
    snapshot: snapshotFixture(),
    timeoutMs: 30,
  });
  assert.equal(result.status, 'timeout');
  assert.equal(result.verdict, undefined);
});

test('判定调用：模型抛错记为 error，不向上抛', async () => {
  const llm: LlmLike = {
    async *stream() {
      throw new Error('provider down');
    },
  };
  const result = await callJudge({
    llm,
    route: { provider: 'p', model: 'm' },
    interceptor: REVIEWER_FIXTURE,
    snapshot: snapshotFixture(),
    timeoutMs: 2000,
  });
  assert.equal(result.status, 'error');
  assert.match(result.error ?? '', /provider down/);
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
  const llm: LlmLike = {
    async *stream() {
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
    async resolveModelInfo() {
      return { reasoning: { efforts: [{ id: 'low' }, { id: 'off' }] } };
    },
  };
  assert.equal(await resolveReasoningEffort(llm, { provider: 'p', model: 'm' }), 'off');
});

test('没有可用档位时不指定 reasoningEffort', async () => {
  let received: { reasoningEffort?: string } = {};
  const llm: LlmLike = {
    async *stream(options) {
      received = options;
      yield { type: 'text-delta', text: '{"verdict":"allow","reasons":[]}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
    async resolveModelInfo() {
      return {};
    },
  };
  const result = await callJudge({
    llm,
    route: { provider: 'p', model: 'm' },
    interceptor: REVIEWER_FIXTURE,
    snapshot: snapshotFixture(),
    timeoutMs: 2000,
  });
  assert.equal(result.status, 'ok');
  assert.equal('reasoningEffort' in received, false);
});
