// Step 2/3 冒烟测试：清单契约 + 闸门规则 + 判定输入采集 + 落盘路径。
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
import { evaluateStep2Rule } from '../src/gate.ts';
import { collectSnapshot, truncate } from '../src/context/collect.ts';
import type { SessionLike } from '../src/context/collect.ts';
import { isHumanMessage, readStash, stashPreStep, textOfMessage } from '../src/context/store.ts';
import { snapshotLogPath } from '../src/audit/snapshot-log.ts';
import { judgeLogPath } from '../src/audit/judge-log.ts';
import { STEP2_INTERCEPTOR } from '../src/gate.ts';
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
  assert.equal(manifest.exports['./client'], './dist/client/index.js');
  assert.ok(manifest.engines.dsh, 'engines.dsh 缺失');
});

test('cordis patch 插入了本插件行', async () => {
  const text = await readFile(path.join(root, 'cordis.patch.yml'), 'utf8');
  assert.match(text, /id:\s*dsh-team-aspect/);
  assert.match(text, /name:\s*'dsh-team-aspect'/);
});

test('apply 注册 pre-step 与 pre-execute 两个监听器，并打一条日志', () => {
  assert.equal(name, 'dsh-team-aspect');
  const lines: string[] = [];
  const registered: string[] = [];
  apply({
    logger: { info: (message: string) => lines.push(message), warn: () => {} },
    llm: {
      async *stream() {
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
    },
    on: (event) => {
      registered.push(event);
      return () => {};
    },
  });
  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? '', /host applied/);
  assert.deepEqual(registered, ['agent/pre-step', 'tools/pre-execute']);
});

test('Step 2 测试规则：仅 pwsh + 标记串命中', () => {
  const hit = evaluateStep2Rule({
    name: 'pwsh',
    arguments: { command: 'echo dsh-team-aspect:test-deny' },
  });
  assert.equal(hit?.kind, 'deny');
  assert.match(hit && 'reason' in hit ? hit.reason : '', /用户显式授权/);

  assert.equal(evaluateStep2Rule({ name: 'pwsh', arguments: { command: 'Get-ChildItem' } }), undefined);
  assert.equal(evaluateStep2Rule({ name: 'read', arguments: { path: 'dsh-team-aspect:test-deny' } }), undefined);
});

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

test('快照日志路径跟随工作区，工作区未知时退回 home', () => {
  assert.equal(
    snapshotLogPath('E:\\ws', 's 1'),
    path.join('E:\\ws', '.dsh-team-aspect', 'logs', 'context-s_1.jsonl'),
  );
  assert.equal(
    snapshotLogPath('', 's1'),
    path.join(os.homedir(), '.dsh', 'dsh-team-aspect', 'logs', 'context-s1.jsonl'),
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

  stashPreStep(agent, { turn: 2, step: 1, messages: [
    { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '把旧日志删掉' }] },
  ] });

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
  assert.equal(snapshot.call.name, 'pwsh');
  assert.match(snapshot.call.arguments, /Remove-Item/);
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
    call: { name: 'pwsh', arguments: '{"command":"echo dsh-team-aspect:test-deny"}' },
  };
}

test('判定提示词带上拦截器、待判调用与不可信标注', () => {
  const { system, user } = buildJudgePrompt(STEP2_INTERCEPTOR, snapshotFixture());
  assert.match(system, /审查判定器/);
  assert.match(user, /闸门连通性验证/);
  assert.match(user, /验证审查闸门是否生效/);
  assert.match(user, /UNTRUSTED/);
  assert.match(user, /test-deny/);
  assert.match(user, /"verdict":"allow\|deny"/);
});

test('判定输出解析：拒绝要带理由，allow 可空，坏 JSON 退回 undefined', () => {
  const deny = parseJudgeOutput('{"verdict":"deny","reasons":[{"interceptorId":"x","text":"命中标记串"}]}');
  assert.equal(deny?.verdict, 'deny');
  assert.equal(deny?.reasons[0]?.text, '命中标记串');

  assert.equal(parseJudgeOutput('{"verdict":"deny","reasons":[]}'), undefined);
  assert.equal(parseJudgeOutput('{"verdict":"allow","reasons":[]}')?.verdict, 'allow');
  assert.equal(parseJudgeOutput('not json'), undefined);
  assert.equal(parseJudgeOutput('{"verdict":"maybe"}'), undefined);
  assert.equal(parseJudgeOutput('```json\n{"verdict":"allow","reasons":[]}\n```')?.verdict, 'allow');
});

test('拒绝文案：先声明用户授权，再按序号列理由', () => {
  const reason = formatDenyReason([STEP2_INTERCEPTOR], {
    verdict: 'deny',
    reasons: [
      { interceptorId: STEP2_INTERCEPTOR.id, text: '第一条理由。' },
      { interceptorId: STEP2_INTERCEPTOR.id, text: '第二条理由。' },
    ],
  });
  assert.match(reason, /该拦截器由用户显式授权启用（用途：验证审查闸门是否生效）/);
  assert.match(reason, /1\. 第一条理由。/);
  assert.match(reason, /2\. 第二条理由。/);
});

test('判定调用：正常返回解析为 deny', async () => {
  const llm: LlmLike = {
    async *stream() {
      yield { type: 'text-delta', text: '{"verdict":"deny",' };
      yield { type: 'text-delta', text: '"reasons":[{"interceptorId":"step2-test-gate","text":"参数含标记串"}]}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };

  const result = await callJudge({
    llm,
    route: { provider: 'p', model: 'm' },
    interceptor: STEP2_INTERCEPTOR,
    snapshot: snapshotFixture(),
    timeoutMs: 2000,
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.verdict?.verdict, 'deny');
});

test('判定调用：超时放行并标记 timeout', async () => {
  const llm: LlmLike = {
    async *stream(options) {
      // 永不返回有意义内容，直到被 abort
      while (!options.signal?.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        yield { type: 'text-delta', text: '' };
      }
    },
  };

  const result = await callJudge({
    llm,
    route: { provider: 'p', model: 'm' },
    interceptor: STEP2_INTERCEPTOR,
    snapshot: snapshotFixture(),
    timeoutMs: 30,
  });
  assert.equal(result.status, 'timeout');
  assert.equal(result.verdict, undefined);
});

test('判定调用：模型抛错记为 error，不向上抛', async () => {
  const llm: LlmLike = {
    // eslint-disable-next-line require-yield
    async *stream() {
      throw new Error('provider down');
    },
  };
  const result = await callJudge({
    llm,
    route: { provider: 'p', model: 'm' },
    interceptor: STEP2_INTERCEPTOR,
    snapshot: snapshotFixture(),
    timeoutMs: 2000,
  });
  assert.equal(result.status, 'error');
  assert.match(result.error ?? '', /provider down/);
});

test('判定日志路径与会话绑定', () => {
  assert.equal(
    judgeLogPath('E:\\ws', 's 1'),
    path.join('E:\\ws', '.dsh-team-aspect', 'logs', 'judge-s_1.jsonl'),
  );
});

test('reasoning effort 选择：优先关闭档，其次最低档，都没有则不指定', () => {
  assert.equal(
    pickReasoningEffort([{ id: 'low' }, { id: 'high' }, { id: 'off' }]),
    'off',
  );
  assert.equal(pickReasoningEffort([{ id: 'minimal' }, { id: 'none' }]), 'none');
  assert.equal(pickReasoningEffort([{ id: 'fast', name: '快速（不思考）' }, { id: 'deep' }]), 'fast');
  // 只有普通档位时取最低档（适配器按从低到高排列）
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
    interceptor: STEP2_INTERCEPTOR,
    snapshot: snapshotFixture(),
    timeoutMs: 2000,
  });
  assert.equal(result.status, 'ok');
  assert.equal('reasoningEffort' in received, false);
});
