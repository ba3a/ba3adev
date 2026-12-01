// Tests for scripts/clean-test-dist.mjs. The script removes fixed paths beside its own folder, so
// each test runs a copy of it in a throwaway folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../clean-test-dist.mjs', import.meta.url));

test('the output of both test builds is removed, and the other caches are kept', () => {
  const root = mkdtempSync(join(tmpdir(), 'ba3a-clean-'));
  try {
    const removed = ['test-dist', 'test-fixture-dist'];
    const kept = ['repos', 'reference', 'images'];
    mkdirSync(join(root, 'scripts'));
    copyFileSync(script, join(root, 'scripts', 'clean-test-dist.mjs'));
    for (const name of [...removed, ...kept]) {
      mkdirSync(join(root, '.cache', name, 'sub'), { recursive: true });
      writeFileSync(join(root, '.cache', name, 'sub', 'file'), 'x');
    }
    const run = (...args) => spawnSync(process.execPath, [join(root, 'scripts', 'clean-test-dist.mjs'), ...args], { encoding: 'utf8' });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    for (const name of removed) assert.ok(!existsSync(join(root, '.cache', name)), `.cache/${name} is removed`);
    for (const name of kept) assert.ok(existsSync(join(root, '.cache', name, 'sub', 'file')), `.cache/${name} is kept`);
    assert.equal(run().status, 0, 'a second run finds nothing to remove and passes');

    for (const [mode, gone, left] of [['fixture', 'test-fixture-dist', 'test-dist'], ['real', 'test-dist', 'test-fixture-dist']]) {
      for (const name of removed) mkdirSync(join(root, '.cache', name), { recursive: true });
      const result = run(mode);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(!existsSync(join(root, '.cache', gone)), `${mode}: .cache/${gone} is removed`);
      assert.ok(existsSync(join(root, '.cache', left)), `${mode}: .cache/${left} is kept`);
    }
    assert.equal(run('other').status, 2, 'an unknown mode is refused');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
