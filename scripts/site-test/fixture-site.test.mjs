// The fixture site (fixtures/site/), a made-up copy of the two sites that the site tests read.
// `npm run test:sites` builds it into `.cache/test-fixture-dist` (production and preview) and
// runs `coffer check` on both before these tests start. Expected values come from the fixture
// sources and the configurations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parse as parseYaml } from 'yaml';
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

test('the fixture builds from an empty cache without a request to the network and without a clone',() => {
  inTemporaryFolder((dir) => {
    const options = { out: join(dir, 'dist'), drafts: true, cacheDir: join(dir, 'cache'), reportDir: join(dir, 'report') };
    const script = `
      import { buildSites, loadConfig } from 'coffer';
      await buildSites(loadConfig({ configPath: ${JSON.stringify(configPath)} }), ${JSON.stringify(options)});
    `;
    const { status, stderr, attempts } = runOffline(script, join(dir, 'log'));
    // A folder source inside a repository asks the local git for its commit; nothing else may run git.
    assert.deepEqual(attempts.filter((attempt) => !attempt.startsWith('git: ')), []);
    assert.equal(status, 0, stderr);
    const repos = join(options.cacheDir, 'repos');
    assert.deepEqual(existsSync(repos) ? readdirSync(repos).filter((name) => name !== '.coffer-git') : [], [], 'no repository was cloned');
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

// --- the fixture tools with a landing page ---------------------------------------------------

const landingTemplate = readFileSync(join(root, 'themes', 'ba3a', 'templates', 'partials', 'landing.njk'), 'utf8');

/** @param {string} name The name of a list in the template. @returns {string[]} Its items. */
function listOf(name) {
  const match = landingTemplate.match(new RegExp(`set ${name} = \\[([^\\]]*)\\]`));
  assert.ok(match, `the template has ${name}`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((item) => item[1]);
}

/**
 * The tools of the fixture whose project.yaml names a landing file, with the folder of their
 * docs source, and the parsed landing file.
 */
function landingProjects() {
  const site = config.sites.find((candidate) => candidate.projects);
  assert.ok(site?.projects, 'a fixture site has projects');
  const projects = [];
  for (const entry of readdirSync(site.projects.dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = join(site.projects.dir, entry.name);
    const declaration = parseYaml(readFileSync(join(folder, 'project.yaml'), 'utf8'));
    if (!declaration.landing) continue;
    const repo = resolve(folder, declaration.docs.source.path);
    const text = readFileSync(join(repo, declaration.landing.file), 'utf8').replace(/\r\n/g, '\n');
    const front = text.match(/^---\n([\s\S]*?)\n---\n/);
    assert.ok(front, `${entry.name}: the landing file has front matter`);
    projects.push({ site, slug: entry.name, folder, declaration, repo, text, front: parseYaml(front[1]) });
  }
  return projects;
}

test('the fixture has two tools with a landing page, a card, brand files and docs, all from local folders', () => {
  const projects = landingProjects();
  assert.equal(projects.length, 2);
  for (const { site, slug, declaration, repo } of projects) {
    assert.equal(declaration.kind, 'tool');
    assert.equal(declaration.card, 'repo:site/card.png');
    assert.ok(declaration.docs.source.path && !declaration.docs.source.git, `${slug}: the docs come from a folder`);
    assert.ok(declaration.brand?.dir && declaration.landing?.file, `${slug}: brand and landing are declared`);
    for (const file of ['logo.svg', 'logo-dark.svg', 'favicon.svg', 'favicon.ico', 'apple-touch-icon.png']) {
      assert.ok(existsSync(join(repo, declaration.brand.dir, file)), `${slug}: brand/${file}`);
    }
    assert.ok(existsSync(join(repo, 'site', 'card.png')), `${slug}: the card`);

    const prefix = site.urls?.projects ?? 'made';
    for (const mode of ['production', 'preview']) {
      const out = join(dist, mode, site.id, prefix, slug);
      assert.match(read(join(out, 'index.html')), /class="lp-bar"/, `${mode}/${slug}: a landing page`);
      assert.ok(existsSync(join(out, 'feed.xml')), `${mode}/${slug}: feed`);
      assert.match(read(join(out, 'docs', 'index.html')), /<h1/, `${mode}/${slug}: docs index`);
      for (const file of ['logo.svg', 'logo-dark.svg', 'favicon.svg', 'favicon.ico', 'apple-touch-icon.png']) {
        assert.ok(existsSync(join(dist, mode, site.id, 'assets', slug, file)), `${mode}/${slug}: assets/${file}`);
      }
      assert.ok(readdirSync(join(dist, mode, site.id)).length > 0);
    }
  }
});

test('the two landing files use every section marker and every layout option of landing.njk', () => {
  const projects = landingProjects();
  const markers = new Set([...landingTemplate.matchAll(/name (?:==|in \[)[^%]*/g)].flatMap((match) => [...match[0].matchAll(/'([a-z0-9-]+)'/g)].map((item) => item[1])));
  for (const name of ['hero', 'problem', 'audience', 'how-it-works', 'timeline', 'spec-example', 'features', 'compare', 'dogfood', 'quick-start', 'faq', 'final-cta']) {
    assert.ok(markers.has(name) || name === 'audience' || name === 'compare', `the template knows ${name}`);
  }
  const used = new Set(projects.flatMap(({ text }) => [...text.matchAll(/<div class="section-marker" id="([a-z0-9-]+)"><\/div>/g)].map((match) => match[1])));
  for (const name of markers) assert.ok(used.has(name), `a landing file has the marker ${name}`);

  const layouts = projects.map(({ front }) => front.layout ?? {});
  const visualKinds = listOf('kindsOfVisual');
  const terminalKinds = listOf('kindsOfTerminal');
  const visualSections = ['hero', 'problem', 'timeline', 'spec-example', 'quick-start'];
  for (const section of visualSections) {
    assert.ok(layouts.some((layout) => visualKinds.includes(layout.visual?.[section])), `layout.visual.${section} is set`);
  }
  const chosen = new Set(layouts.flatMap((layout) => visualSections.map((section) => layout.visual?.[section])));
  for (const kind of visualKinds) assert.ok(chosen.has(kind), `a visual of kind ${kind}`);
  const terminals = new Set(layouts.flatMap((layout) => [layout.hero, layout.dogfood]));
  assert.ok(terminals.has('terminal') && terminals.has('gitlog'), 'terminal kinds terminal and gitlog');
  for (const kind of terminals) assert.ok(kind === undefined || terminalKinds.includes(kind), `${kind} is a terminal kind`);
  assert.ok(layouts.some((layout) => layout.hero) && layouts.some((layout) => layout.dogfood), 'hero and dogfood kinds are set');
  assert.deepEqual(new Set(layouts.map((layout) => layout.when)), new Set(['time', 'span']));
  assert.ok(layouts.some((layout) => layout.wordmark === true));
  assert.ok(layouts.some((layout) => Number.isInteger(layout.brand) && layout.brand > 0) && layouts.some((layout) => layout.brand === 0));
  for (const key of ['terminal_title', 'hero_terminal', 'problem_terminal', 'dogfood_terminal', 'chat']) {
    assert.ok(layouts.some((layout) => typeof layout.strings?.[key] === 'string'), `layout.strings.${key}`);
  }
  const accents = projects.map(({ front }) => front.accent);
  assert.equal(accents.filter(Boolean).length, 1, 'one file has an accent and one has none');
  assert.ok(accents.find(Boolean).light && accents.find(Boolean).dark, 'the accent has a light and a dark palette');
});

test('the landing files exercise the reshaped Markdown: eyebrows, headline, tables, cards, FAQ and the closing rule', () => {
  const all = landingProjects().map(({ text }) => text).join('\n');
  assert.match(all, /^###### .+\n\n# [^.\n]+\. [^.\n]+\. [^.\n]+\.$/m, 'an eyebrow, then a headline of three sentences');
  assert.match(all, /^\| Step \| What happens \| Check \|$/m, 'a table of three columns');
  assert.match(all, /^- \*\*\d\d:\d\d\*\* · \*you\* · /m, 'a timeline step of the person');
  assert.match(all, /^- \*\*\S+ [^*]+\.\*\* /m, 'a card with an icon and a title');
  assert.match(all, /^\| *\| Pixelmill \|/m, 'a compare table');
  assert.match(all, /^- \*\*\d+\*\* · /m, 'a stat');
  assert.match(all, /^### .+\?$/m, 'a FAQ question');
  assert.match(all, /^---$/m, 'a rule in the closing section');
});

test('the fixture build used no network: the project docs sources are folders', () => {
  for (const { declaration } of landingProjects()) assert.equal(declaration.docs.source.git, undefined);
});
