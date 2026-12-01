// Mechanical checks of AUTHORING.md and README.md: what they point at exists, and what the reader copies
// from them works. Every `npm run` script they name is in package.json, every relative link and anchor
// resolves, every repository path in a code span exists, every credential variable they name is in
// .env.local.example, the engine accepts every front matter and YAML example, and each documented
// new-post command creates one draft in a throwaway copy of the configuration. Wording and headings are
// free to change, as long as the links to a heading follow it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { discoverPosts, loadConfig, loadProjects, normalizeConfig, parsePostSource, parseSeriesMeta, parseTagMeta } from 'coffer';
import YAML from 'yaml';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (/** @type {string} */ name) => readFileSync(join(root, name), 'utf8');

const authoring = read('AUTHORING.md');
const packageJson = JSON.parse(read('package.json'));
const envExample = read('.env.local.example');
const documents = [
  { name: 'AUTHORING.md', text: authoring },
  { name: 'README.md', text: read('README.md') },
];

/**
 * @param {string} text
 * @returns {{ lang: string, body: string }[]} The fenced code blocks of a Markdown text.
 */
function fences(text) {
  /** @type {{ lang: string, body: string }[]} */
  const found = [];
  const re = /^( *)```([\w-]*)[^\n]*\n([\s\S]*?)^ *```[ \t]*$/gm;
  for (const match of text.matchAll(re)) {
    const indent = match[1].length;
    const body = match[3]
      .split('\n')
      .map((line) => line.slice(Math.min(indent, line.length - line.trimStart().length)))
      .join('\n');
    found.push({ lang: match[2], body });
  }
  return found;
}

/** @param {string} text @returns {string} The text without its fenced code blocks. */
function withoutFences(text) {
  return text.replace(/^ *```[\s\S]*?^ *```[ \t]*$/gm, '');
}

/** @param {string} heading @returns {string} The anchor GitHub makes from a heading. */
function slugify(heading) {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/** @param {string} text @returns {string[]} The anchors of the headings of a Markdown text. */
function anchorsOf(text) {
  /** @type {string[]} */
  const anchors = [];
  const counts = new Map();
  for (const match of withoutFences(text).matchAll(/^#{1,6} +(.+?) *#*$/gm)) {
    const base = slugify(match[1]);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    anchors.push(seen === 0 ? base : `${base}-${seen}`);
  }
  return anchors;
}

/**
 * Runs a check in a new temporary folder and removes the folder afterwards.
 *
 * @param {(dir: string) => void} check
 */
function inTempDir(check) {
  const dir = mkdtempSync(join(tmpdir(), 'authoring-docs-'));
  try {
    check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('every npm script the documents mention exists in package.json', () => {
  let checked = 0;
  for (const { name, text } of documents) {
    for (const [, script] of text.matchAll(/\bnpm run ([\w:-]+)/g)) {
      assert.ok(script in packageJson.scripts, `${name} mentions "npm run ${script}", which package.json does not define`);
      checked += 1;
    }
  }
  assert.ok(checked >= 1, 'no npm script was checked');
});

test('every relative link of the documents leads to a file and, for Markdown, to a heading', () => {
  let checked = 0;
  for (const { name, text } of documents) {
    for (const match of withoutFences(text).matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = match[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const [path, anchor] = target.split('#');
      const file = path === '' ? join(root, name) : resolve(root, dirname(name), path);
      assert.ok(existsSync(file), `${name}: the link "${target}" leads to ${relative(root, file)}, which does not exist`);
      if (anchor !== undefined && statSync(file).isFile() && file.endsWith('.md')) {
        assert.ok(
          anchorsOf(readFileSync(file, 'utf8')).includes(anchor),
          `${name}: the link "${target}" leads to a heading that ${relative(root, file)} does not have`,
        );
      }
      checked += 1;
    }
  }
  assert.ok(checked >= 1, 'no relative link was checked');
});

test('every repository path the documents name in code exists', () => {
  const roots = /^(\.github|scripts|deploy|content|themes|generators|build-support)\//;
  const rootFiles = ['coffer.yaml', 'media.lock.json', '.env.local.example', '.nvmrc', 'package.json', 'AUTHORING.md'];
  let checked = 0;
  for (const { name, text } of documents) {
    for (const match of text.matchAll(/`([^`\s]+)`/g)) {
      const token = match[1].replace(/\/$/, '');
      if (token.includes('{') || token.includes('*') || token.includes('<')) continue;
      if (roots.test(token) || rootFiles.includes(token)) {
        assert.ok(existsSync(join(root, token)), `${name} names \`${token}\`, which does not exist`);
        checked += 1;
      }
    }
  }
  assert.ok(checked >= 1, 'no repository path was checked');
});

test('every credential variable the documents name is in .env.local.example', () => {
  let checked = 0;
  for (const { name, text } of documents) {
    for (const variable of new Set(text.match(/\b(?:CLOUDFLARE|R2)_[A-Z0-9_]+\b/g) ?? [])) {
      assert.match(envExample, new RegExp(`^${variable}=`, 'm'), `${name} names ${variable}, which .env.local.example lacks`);
      checked += 1;
    }
  }
  assert.ok(checked >= 1, 'no credential variable was checked');
});

test('every front matter example parses with the engine', () => {
  let checked = 0;
  for (const { body } of fences(authoring)) {
    if (!body.startsWith('---\n')) continue;
    assert.doesNotThrow(
      // The same reader as the build, with the time zone of the sites.
      () => parsePostSource({ file: 'example/index.md', text: `${body}\n\nText.\n`, slug: 'example', kind: 'folder', dir: 'example' }, { timezone: 'Europe/Samara' }),
      `the engine rejects a front matter example:\n${body}`,
    );
    checked += 1;
  }
  assert.ok(checked >= 1, 'no front matter example was checked');
});

/** Keys that mark a YAML example as a `project.yaml`, whole or in part. */
const PROJECT_EXAMPLE_KEYS = ['kind', 'landing', 'brand', 'docs'];

/**
 * Loads a `project.yaml` example with the engine, as the only project of a temporary projects folder
 * with placeholder files. An example without `kind` shows only some keys, so a minimal tool completes it.
 *
 * @param {string} body The text of the example.
 * @param {Record<string, unknown>} data The parsed example.
 */
function loadProjectExample(body, data) {
  const base = { name: 'example', pitch: 'Example.', kind: 'tool', status: 'idea', card: 'card.png', repo: 'https://github.com/example/example' };
  const project = 'kind' in data ? data : { ...base, ...data };
  inTempDir((dir) => {
    const folder = join(dir, 'example');
    mkdirSync(folder);
    writeFileSync(join(folder, 'project.yaml'), 'kind' in data ? body : YAML.stringify(project));
    // A landing page replaces index.md; the engine rejects a project that has both.
    if (!('landing' in project)) writeFileSync(join(folder, 'index.md'), 'Text.\n');
    // A card of the project folder must exist; `repo:` names a file of the docs source, which is not fetched.
    if (typeof project.card === 'string' && !project.card.startsWith('repo:')) {
      const card = resolve(folder, project.card);
      // A path that leaves the folder is not written: the engine rejects it.
      if (card.startsWith(folder + sep)) {
        mkdirSync(dirname(card), { recursive: true });
        writeFileSync(card, 'placeholder');
      }
    }
    loadProjects(dir);
  });
}

/** The engine loaders for the other YAML examples. Each one throws when it does not accept an example. */
const LOADERS = {
  'tags.yaml': (/** @type {string} */ body) => assert.deepEqual(parseTagMeta('tags.yaml', body).warnings, []),
  'series.yaml': (/** @type {string} */ body) => assert.deepEqual(parseSeriesMeta('series.yaml', body).warnings, []),
  'a site of coffer.yaml': (/** @type {string} */ _body, /** @type {Record<string, unknown>} */ data) => {
    const site = { id: 'example', baseUrl: 'https://example.com', title: 'Example', ...data };
    normalizeConfig({ sites: [site] }, { file: join(tmpdir(), 'coffer.yaml') });
  },
};

test('every YAML example is accepted by the engine', () => {
  let checked = 0;
  let declarations = 0;
  for (const { lang, body } of fences(authoring)) {
    if (lang !== 'yaml' && lang !== 'yml') continue;
    const data = YAML.parse(body);
    assert.ok(data !== null && typeof data === 'object', `a YAML example is empty:\n${body}`);
    checked += 1;
    if (PROJECT_EXAMPLE_KEYS.some((key) => key in data)) {
      assert.doesNotThrow(() => loadProjectExample(body, data), `the engine rejects a project.yaml example:\n${body}`);
      if ('kind' in data) declarations += 1;
      continue;
    }
    const reasons = [];
    const accepted = Object.entries(LOADERS).some(([file, load]) => {
      try {
        load(body, data);
        return true;
      } catch (error) {
        reasons.push(`as ${file}: ${/** @type {Error} */ (error).message}`);
        return false;
      }
    });
    assert.ok(accepted, `no engine loader accepts a YAML example:\n${body}\n${reasons.join('\n')}`);
  }
  assert.ok(checked >= 1, 'no YAML example was checked');
  assert.ok(declarations >= 1, 'no whole project.yaml example was checked');
});

/** @param {string} text @returns {string[][]} The arguments of each `npm run new` command in the code blocks. */
function newPostCommands(text) {
  return fences(text).flatMap(({ body }) =>
    [...body.matchAll(/^npm run new -- (.+)$/gm)].map((command) => [...command[1].matchAll(/"([^"]*)"|(\S+)/g)].map((word) => word[1] ?? word[2])),
  );
}

/**
 * Copies the configuration of this repository into a folder and creates the empty folders it names.
 *
 * @param {string} dir
 * @returns {import('coffer').CofferConfig} The configuration of the copy.
 */
function writeSkeleton(dir) {
  const configPath = join(dir, 'coffer.yaml');
  copyFileSync(join(root, 'coffer.yaml'), configPath);
  const config = loadConfig({ configPath });
  for (const site of config.sites) {
    const folders = [site.theme, site.projects?.dir, ...site.blogs.map((blog) => blog.dir)];
    for (const folder of folders) if (folder) mkdirSync(folder, { recursive: true });
  }
  return config;
}

test('each documented new-post command creates one draft in a throwaway copy of the configuration', () => {
  const commands = newPostCommands(authoring);
  assert.ok(commands.length >= 1, 'no new-post command was checked');
  const engine = join(root, 'node_modules', 'coffer', 'bin', 'coffer.js');
  inTempDir((dir) => {
    const config = writeSkeleton(dir);
    const posts = () => config.sites.flatMap((site) => site.blogs.flatMap((blog) => discoverPosts(blog.dir, { timezone: site.timezone })));
    for (const args of commands) {
      const command = `npm run new -- ${args.join(' ')}`;
      const before = new Set(posts().map((post) => post.file));
      const result = spawnSync(process.execPath, [engine, 'new', ...args, '--config', config.file], { encoding: 'utf8' });
      assert.equal(result.status, 0, `"${command}" failed: ${result.stderr}`);
      const created = posts().filter((post) => !before.has(post.file));
      assert.deepEqual(created.map((post) => post.draft), [true], `"${command}" must create one draft`);
    }
  });
});
