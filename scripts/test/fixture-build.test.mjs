// Tests for scripts/lib/fixture-build.mjs, with a made-up build in a throwaway folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ensureFixtureBuild } from '../lib/fixture-build.mjs';

/** @param {(root: string) => Promise<void>} run */
async function inFolder(run) {
  const root = mkdtempSync(join(tmpdir(), 'ba3a-fixture-build-'));
  try {
    mkdirSync(join(root, 'input'));
    writeFileSync(join(root, 'input', 'a.txt'), 'one');
    await run(root);
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/** @param {string} root A build that counts how often it ran. */
function counter(root) {
  const state = { count: 0 };
  const build = async (/** @type {string} */ _root, /** @type {string} */ folder) => {
    state.count += 1;
    writeFileSync(join(folder, 'page'), readFileSync(join(root, 'input', 'a.txt')));
  };
  return { state, ensure: () => ensureFixtureBuild({ root, inputs: ['input'], build }) };
}

test('it builds once, and again only when an input changes', () =>
  inFolder(async (root) => {
    const { state, ensure } = counter(root);
    const first = await ensure();
    assert.equal(await ensure(), first);
    assert.equal(state.count, 1);

    writeFileSync(join(root, 'input', 'a.txt'), 'two');
    const second = await ensure();
    assert.notEqual(second, first);
    assert.equal(readFileSync(join(second, 'page'), 'utf8'), 'two');
    assert.ok(existsSync(first), 'a test that still reads the earlier build keeps it');

    mkdirSync(join(root, 'input', '.cache'));
    writeFileSync(join(root, 'input', '.cache', 'x'), 'x');
    assert.equal(await ensure(), second, 'a cache is not an input');
    assert.equal(state.count, 2);
  }));

test('processes that ask at the same time share one build', () =>
  inFolder(async (root) => {
    const module = JSON.stringify(new URL('../lib/fixture-build.mjs', import.meta.url).href);
    const code = `
      import { appendFileSync, writeFileSync } from 'node:fs';
      import { setTimeout } from 'node:timers/promises';
      const { ensureFixtureBuild } = await import(${module});
      const root = process.argv[1];
      console.log(await ensureFixtureBuild({ root, inputs: ['input'], build: async (_, folder) => {
        appendFileSync(root + '/builds', 'x');
        await setTimeout(500);
        writeFileSync(folder + '/page', '');
      } }));`;
    const runs = await Promise.all(
      Array.from({ length: 4 }, () => new Promise((resolve) => {
        const child = spawn(process.execPath, ['--input-type=module', '--eval', code, root], { stdio: ['ignore', 'pipe', 'inherit'] });
        let output = '';
        child.stdout.on('data', (text) => (output += text));
        child.on('close', (status) => resolve({ status, output }));
      })),
    );
    for (const run of runs) assert.deepEqual(run, runs[0]);
    assert.equal(runs[0].status, 0);
    assert.equal(readFileSync(join(root, 'builds'), 'utf8'), 'x');
  }));

test('a failed build fails the request, leaves no lock and is tried again by the next one', () =>
  inFolder(async (root) => {
    const build = async () => {
      throw new Error('a bad template');
    };
    await assert.rejects(ensureFixtureBuild({ root, inputs: ['input'], build }), /a bad template/);
    assert.ok(!existsSync(join(root, '.cache', 'test-fixture-dist', 'lock')));
    // The failure is of an earlier run.
    const past = new Date(Date.now() - 60_000);
    const base = join(root, '.cache', 'test-fixture-dist');
    for (const name of readdirSync(base).filter((entry) => entry.endsWith('.failed'))) utimesSync(join(base, name), past, past);
    const { state, ensure } = counter(root);
    await ensure();
    assert.equal(state.count, 1);
  }));

test('the lock of a process that has ended, and a build that was cut off, do not get in the way', () =>
  inFolder(async (root) => {
    const { state, ensure } = counter(root);
    const folder = await ensure();
    rmSync(join(folder, 'complete'));
    writeFileSync(join(folder, 'half'), '');
    const ended = spawnSync(process.execPath, ['--eval', '']).pid;
    writeFileSync(join(root, '.cache', 'test-fixture-dist', 'lock'), String(ended));
    assert.equal(await ensure(), folder);
    assert.equal(state.count, 2);
    assert.ok(!existsSync(join(folder, 'half')));
  }));

test('a build that nobody used for a day is removed', () =>
  inFolder(async (root) => {
    const { ensure } = counter(root);
    const old = await ensure();
    const past = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    utimesSync(join(old, 'complete'), past, past);
    writeFileSync(join(root, 'input', 'a.txt'), 'two');
    const current = await ensure();
    assert.ok(!existsSync(old));
    assert.ok(existsSync(current));
  }));
