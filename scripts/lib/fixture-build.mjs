// The build of the fixture site (scripts/site-test/fixtures/site) that the site and layout tests
// read. A test asks for it with `await ensureFixtureBuild()` and never relies on another test, or
// on another npm script, having run before it.
//
// The build is in a folder of `.cache/test-fixture-dist` that is named by a hash of everything it
// is made from: the fixtures, the themes, coffer and the locked dependencies. So a changed input
// gives a new folder, a stale build is never read, and a second request costs only the hash.
// `node --test` runs each test file in a process of its own: a lock file lets one of them build
// while the others wait.
//
// The folder holds `production/` and `preview/` (with drafts), both checked with `coffer check`,
// and `report.json`, the report of the production build.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('../..', import.meta.url));

/** What the build is made from, relative to the repository. */
const INPUTS = ['scripts/site-test/fixtures', 'themes', 'node_modules/coffer', 'package-lock.json', 'scripts/lib/fixture-build.mjs'];

/** Folders inside the inputs that hold results or other packages. */
const SKIPPED = new Set(['.cache', '.coffer', 'node_modules']);

/** A build that no test has asked for since this long is removed. */
const KEEP_MS = 24 * 60 * 60 * 1000;

/** Written last, so a build that was cut off is never read. */
const COMPLETE = 'complete';

/** @param {string} path @returns {string[]} The files at and below a path, in a stable order. */
function filesOf(path) {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => !SKIPPED.has(entry.name))
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => filesOf(join(path, entry.name)));
}

/** @param {string} root @param {string[]} inputs @returns {string} A hash of the names and contents of the inputs. */
function fingerprint(root, inputs) {
  const hash = createHash('sha256');
  for (const input of inputs) {
    for (const file of filesOf(join(root, input))) {
      const bytes = readFileSync(file);
      hash.update(`${relative(root, file).split('\\').join('/')}\0${bytes.length}\0`).update(bytes);
    }
  }
  return hash.digest('hex').slice(0, 16);
}

/** @param {string} root @param {string[]} args @returns {Promise<void>} */
function coffer(root, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, 'node_modules', 'coffer', 'bin', 'coffer.js'), ...args], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => (output += text));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`coffer ${args.join(' ')} exited with ${code}\n${output}`))));
  });
}

/** Builds and checks the fixture site. @param {string} root @param {string} folder */
async function buildFixture(root, folder) {
  const site = join(root, 'scripts', 'site-test', 'fixtures', 'site');
  const config = ['--config', join(site, 'coffer.yaml')];
  // One after the other: both write to the cache and the report beside the configuration.
  for (const [mode, flags] of /** @type {const} */ ([['preview', ['--drafts']], ['production', []]])) {
    const out = ['--out', join(folder, mode)];
    await coffer(root, ['build', ...config, ...flags, ...out]);
    await coffer(root, ['check', ...config, ...out]);
  }
  copyFileSync(join(site, '.coffer', 'report.json'), join(folder, 'report.json'));
}

/** @param {number} pid @returns {boolean} */
function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM';
  }
}

/**
 * Takes the lock, unless a running process has it. The lock of a process that ended without
 * removing it is dropped.
 *
 * @param {string} lock
 * @returns {boolean}
 */
function takeLock(lock) {
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx' });
    return true;
  } catch (error) {
    const { code } = /** @type {NodeJS.ErrnoException} */ (error);
    // Windows answers EPERM while another process removes the file.
    if (code !== 'EEXIST' && code !== 'EPERM') throw error;
  }
  try {
    const owner = Number(readFileSync(lock, 'utf8'));
    // An empty file belongs to a process that is about to write its id.
    const abandoned = owner > 0 ? !isRunning(owner) : Date.now() - statSync(lock).mtimeMs > 10_000;
    if (abandoned) rmSync(lock, { force: true });
  } catch (error) {
    if (!['ENOENT', 'EPERM', 'EBUSY'].includes(/** @type {NodeJS.ErrnoException} */ (error).code ?? '')) throw error;
  }
  return false;
}

/** Removes the builds that no test has used lately. @param {string} base @param {string} current */
function removeOld(base, current) {
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === current) continue;
    const folder = join(base, entry.name);
    const used = existsSync(join(folder, COMPLETE)) ? join(folder, COMPLETE) : folder;
    if (Date.now() - statSync(used).mtimeMs > KEEP_MS) rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/**
 * Gives the folder of the current build of the fixture site, and builds it first when there is none.
 *
 * @param {object} [options] Other values than the defaults are for the tests of this module.
 * @param {string} [options.root]
 * @param {string[]} [options.inputs]
 * @param {(root: string, folder: string) => Promise<void>} [options.build]
 * @returns {Promise<string>}
 */
export async function ensureFixtureBuild({ root = repository, inputs = INPUTS, build = buildFixture } = {}) {
  const base = join(root, '.cache', 'test-fixture-dist');
  const name = fingerprint(root, inputs);
  const folder = join(base, name);
  const complete = join(folder, COMPLETE);
  const failed = join(base, `${name}.failed`);
  const lock = join(base, 'lock');
  const started = Date.now();
  mkdirSync(base, { recursive: true });

  while (!existsSync(complete)) {
    if (!takeLock(lock)) {
      await sleep(100);
      continue;
    }
    try {
      if (existsSync(complete)) break;
      // The process this one waited for failed: its answer holds, a second try would only take time.
      if (existsSync(failed) && statSync(failed).mtimeMs >= started) throw new Error(readFileSync(failed, 'utf8'));
      rmSync(failed, { force: true });
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      mkdirSync(folder, { recursive: true });
      try {
        await build(root, folder);
      } catch (error) {
        writeFileSync(failed, `The fixture site does not build. ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
      writeFileSync(complete, '');
      removeOld(base, name);
    } finally {
      rmSync(lock, { force: true });
    }
  }
  const now = new Date();
  utimesSync(complete, now, now);
  return folder;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(await ensureFixtureBuild());
}
