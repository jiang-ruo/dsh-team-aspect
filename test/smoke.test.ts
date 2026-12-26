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
