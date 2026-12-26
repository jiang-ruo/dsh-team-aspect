// Step 2 冒烟测试：清单契约 + 闸门行为。不涉及运行中的 DSH。
//
// 测试是「期望值」的来源，所以这里写的是字面量，而不是从 src 里引常量：
// 常量从 src 引会让「常量写错」和「测试跟着错」同时发生，断言就失去意义。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { apply, name } from '../src/index.ts';
import { evaluateStep2Rule, registerGate } from '../src/gate.ts';
import type { GateContext, PreToolDecision, ToolCall } from '../src/gate.ts';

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

test('host 入口导出 name 与 apply，apply 打一条日志并注册闸门', () => {
  assert.equal(name, 'dsh-team-aspect');
  assert.equal(typeof apply, 'function');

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
  assert.deepEqual(registered, ['tools/pre-execute']);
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
  assert.equal(evaluateStep2Rule({ name: 'pwsh' }), undefined);
});

test('闸门注册为 prepend，命中返回 deny，未命中交给 next', async () => {
  type Listener = (
    exec: ToolCall,
    next: () => Promise<PreToolDecision>,
  ) => Promise<PreToolDecision>;

  let listener: Listener | undefined;
  let options: { prepend?: boolean } | undefined;

  const ctx: GateContext = {
    logger: { info: () => {}, warn: () => {} },
    on: (event, registered, opts) => {
      assert.equal(event, 'tools/pre-execute');
      listener = registered;
      options = opts;
      return () => {};
    },
  };

  registerGate(ctx);
  assert.equal(options?.prepend, true);
  assert.equal(typeof listener, 'function');

  let nextCalls = 0;
  const next = async (): Promise<PreToolDecision> => {
    nextCalls += 1;
    return { kind: 'allow' };
  };

  const denied = await listener!(
    { name: 'pwsh', arguments: { command: 'dsh-team-aspect:test-deny' }, callId: 'c1' },
    next,
  );
  assert.equal(denied.kind, 'deny');
  assert.equal(nextCalls, 0);

  const allowed = await listener!({ name: 'read', arguments: { path: 'a.txt' } }, next);
  assert.equal(allowed.kind, 'allow');
  assert.equal(nextCalls, 1);
});

test('client 入口走 ModuleLoader 契约', async () => {
  const text = await readFile(path.join(root, 'src/client/index.ts'), 'utf8');
  assert.match(text, /__ModuleLoader__\.load\(/);
  assert.match(text, /id:\s*CLIENT_MODULE_ID/);
  assert.ok(text.includes(`'${manifest.name}'`), '客户端模块 id 的取值应与包名一致');
});
