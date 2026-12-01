// The fixture site (fixtures/site/), a made-up copy of the two sites that the site tests read.
// `npm run test:sites` builds it into `.cache/test-fixture-dist` (production and preview) and
// runs `coffer check` on both before these tests start. Expected values come from the fixture
// sources and the configurations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { CONFIG_FILE_NAME, MANIFEST_FILE_NAME, discoverPosts, loadConfig } from 'coffer';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtureDir = join(root, 'scripts', 'site-test', 'fixtures', 'site');
const configPath = join(fixtureDir, CONFIG_FILE_NAME);
const dist = join(root, '.cache', 'test-fixture-dist');
const config = loadConfig({ configPath });
const real = loadConfig({ configPath: join(root, CONFIG_FILE_NAME) });

/** @param {string} path @returns {string} */
function read(path) {
  assert.ok(existsSync(path), `${path} exists (run "npm run test:sites")`);
  return readFileSync(path, 'utf8');
}

/** @param {'production' | 'preview'} mode @param {string} siteId */
const manifestOf = (mode, siteId) => JSON.parse(read(join(dist, mode, siteId, MANIFEST_FILE_NAME)));

/**
 * The settings of a site that the fixture takes from the real configuration, with folders written
 * relative to the content folder of the site.
 *
 * @param {import('coffer').SiteConfig} site
 */
function sharedSettings(site) {
  const inContent = (/** @type {string} */ dir) => relative(site.contentDir, dir).split('\\').join('/');
  return {
    id: site.id,
    theme: site.theme,
    lang: site.lang,
    timezone: site.timezone,
    typography: site.typography,
    blogs: site.blogs.map(({ id, dir, prefix, index, shareSummary }) => ({ id, dir: inContent(dir), prefix, index, shareSummary })),
    urls: site.urls,
    location: site.location,
    projects: site.projects && { ...site.projects, dir: inContent(site.projects.dir) },
  };
}

test('the fixture configuration has the sites, themes and settings of the real one', () => {
  assert.deepEqual(config.sites.map(sharedSettings), real.sites.map(sharedSettings));
});

test('the fixture sites have their own content folders and .example addresses', () => {
  for (const site of config.sites) {
    assert.ok(!relative(fixtureDir, site.contentDir).startsWith('..'), `${site.contentDir} is a folder of the fixture`);
    assert.ok(new URL(site.baseUrl).hostname.endsWith('.example'), `${site.baseUrl} is an .example address`);
  }
});

for (const site of config.sites) {
  for (const blog of site.blogs) {
    test(`${site.id}/${blog.id}: the production build omits the draft posts and the preview build shows them`, () => {
      const posts = discoverPosts(blog.dir, { timezone: site.timezone });
      const drafts = posts.filter((post) => post.draft);
      const published = posts.filter((post) => !post.draft);
      assert.ok(drafts.length > 0 && published.length > 0, 'the blog has a draft post and a published one');

      for (const [mode, expected] of /** @type {const} */ ([['production', published], ['preview', posts]])) {
        const built = manifestOf(mode, site.id).posts.filter((/** @type {{ blog: string }} */ post) => post.blog === blog.id);
        assert.deepEqual(built.map((/** @type {{ slug: string }} */ post) => post.slug).sort(), expected.map((post) => post.slug).sort(), mode);
      }

      const prefix = blog.prefix === '' ? '' : `${blog.prefix}/`;
      for (const { slug, title } of drafts) {
        const url = `/${prefix}${encodeURI(slug)}/`;
        const file = `${prefix}${slug}/index.html`;
        assert.ok(!existsSync(join(dist, 'production', site.id, file)), `production has no ${file}`);
        for (const list of [`${prefix}index.html`, `${prefix}feed.xml`, 'sitemap.xml']) {
          assert.ok(!read(join(dist, 'production', site.id, list)).includes(url), `production ${list} does not name ${url}`);
        }
        assert.ok(read(join(dist, 'preview', site.id, file)).includes('<h1'), `preview shows "${title}"`);
        assert.ok(read(join(dist, 'preview', site.id, `${prefix}index.html`)).includes(url), `the preview blog index links ${url}`);
      }
    });
  }
}

/**
 * Runs a script in a child process that has the offline guard.
 *
 * @param {string} script An ES module.
 * @param {string} log File that receives the refused attempts.
 */
function runOffline(script, log) {
  const guard = pathToFileURL(join(root, 'scripts', 'site-test', 'lib', 'offline-guard.mjs')).href;
  const result = spawnSync(process.execPath, ['--import', guard, '--input-type=module', '--eval', script], {
    cwd: root,
    env: { ...process.env, OFFLINE_GUARD_LOG: log },
    encoding: 'utf8',
  });
  return { ...result, attempts: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [] };
}

/** @param {(dir: string) => void} body */
function inTemporaryFolder(body) {
  const dir = mkdtempSync(join(tmpdir(), 'ba3a-fixture-site-'));
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the offline guard records a network request and a run of git, also when the caller catches the error', () => {
  inTemporaryFolder((dir) => {
    const script = `
      import { spawnSync } from 'node:child_process';
      import { connect } from 'node:net';
      await fetch('https://host.example/').catch(() => {});
      try { connect(9, '127.0.0.1'); } catch {}
      try { spawnSync('git', ['--version']); } catch {}
    `;
    const { status, stderr, attempts } = runOffline(script, join(dir, 'log'));
    assert.equal(status, 0, stderr);
    assert.deepEqual(attempts, ['fetch https://host.example/', 'network connection', 'git: git']);
  });
});

test('the fixture builds from an empty cache without a request to the network and without git', () => {
  inTemporaryFolder((dir) => {
    const options = { out: join(dir, 'dist'), drafts: true, cacheDir: join(dir, 'cache'), reportDir: join(dir, 'report') };
    const script = `
      import { buildSites, loadConfig } from 'coffer';
      await buildSites(loadConfig({ configPath: ${JSON.stringify(configPath)} }), ${JSON.stringify(options)});
    `;
    const { status, stderr, attempts } = runOffline(script, join(dir, 'log'));
    assert.deepEqual(attempts, []);
    assert.equal(status, 0, stderr);
    assert.ok(!existsSync(join(options.cacheDir, 'repos')), 'no repository was cloned');
  });
});

test('git ignores what the fixture build writes beside its configuration', () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_')));
  for (const path of [join(fixtureDir, '.cache', 'images', 'file'), join(fixtureDir, '.coffer', 'report.json'), join(dist, 'production', 'file')]) {
    const result = spawnSync('git', ['check-ignore', '-q', '--no-index', '--', path], { cwd: root, env, encoding: 'utf8' });
    assert.equal(result.status, 0, `git ignores ${relative(root, path)} ${result.stderr}`);
  }
});

test('the fixture game has a page with a press kit, downloadable logos, a font, a project block and a feed', () => {
  const site = config.sites.find((candidate) => candidate.projects);
  assert.ok(site?.projects, 'a fixture site has projects');
  const folder = join(site.projects.dir, 'tumble');
  const yaml = readFileSync(join(folder, 'project.yaml'), 'utf8');
  assert.match(yaml, /^kind: game$/m);
  assert.match(yaml, /^pressKit:$/m);
  assert.doesNotMatch(yaml, /^\s+(itch|steam): \S/m, 'no store link');
  for (const file of ['logo.png', 'logo.svg', 'card.png', 'key-art.png', 'OFL-Handjet.txt']) assert.ok(existsSync(join(folder, file)), file);
  assert.equal(readFileSync(join(folder, 'handjet-latin-700.woff2')).subarray(0, 4).toString('latin1'), 'wOF2', 'the font is a woff2 file');

  const prefix = site.urls?.projects ?? 'made';
  for (const mode of ['production', 'preview']) {
    const out = join(dist, mode, site.id, prefix, 'tumble');
    const page = read(join(out, 'index.html'));
    assert.match(page, /id="press-kit"/, `${mode}: press kit section`);
    assert.match(page, /class="game-page"/, `${mode}: game page wrapper`);
    assert.match(page, /press-kit\/tumble-logo-01\.png/, `${mode}: PNG logo download`);
    assert.match(page, /press-kit\/tumble-logo-02\.svg/, `${mode}: SVG logo download`);
    assert.ok(existsSync(join(out, 'press-kit', 'tumble-logo-01.png')) && existsSync(join(out, 'press-kit', 'tumble-logo-02.svg')), `${mode}: logo files`);
    assert.ok(existsSync(join(out, 'feed.xml')), `${mode}: project feed`);
    assert.match(page, /checking-the-route/, `${mode}: the project block links the tagged post`);
  }
});
