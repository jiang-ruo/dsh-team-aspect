// Step 1 冒烟测试：只验证清单与入口契约，不涉及运行中的 DSH。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { apply, name } from '../src/index.ts';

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

test('host 入口导出 name 与 apply，apply 恰好打一条日志', () => {
  assert.equal(name, 'dsh-team-aspect');
  assert.equal(typeof apply, 'function');

  const lines: string[] = [];
  apply({ logger: { info: (message: string) => lines.push(message) } });
  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? '', /host applied/);
});

test('client 入口走 ModuleLoader 契约', async () => {
  const text = await readFile(path.join(root, 'src/client/index.ts'), 'utf8');
  assert.match(text, /__ModuleLoader__\.load\(/);
  assert.match(text, /id:\s*'dsh-team-aspect'/);
});
