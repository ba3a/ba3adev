// Rules about the projects of the ba3a site, checked on the fixture site: its sources
// (fixtures/site/content/ba3a.dev/projects), its configuration and its production build in
// `.cache/test-fixture-dist/production`. `npm run test:sites` builds that output and runs
// `coffer check` on it before these tests start. The tests select projects by kind and by the
// presence of a landing page; every expected value comes from a `project.yaml` of the fixture.
// Nothing here reads `content/` of the repository or a cloned repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse as parseYaml } from 'yaml';
import { loadConfig } from 'coffer';

import { contrastRatio, readRules, readSchemes } from './lib/wcag.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtureDir = join(root, 'scripts', 'site-test', 'fixtures', 'site');
const dist = join(root, '.cache', 'test-fixture-dist', 'production', 'ba3a.dev');
const config = loadConfig({ configPath: join(fixtureDir, 'coffer.yaml') });
const site = /** @type {import('coffer').SiteConfig} */ (config.sites.find((candidate) => candidate.id === 'ba3a.dev'));
const projectsDir = /** @type {string} */ (site.projects?.dir);
const stylesheet = readFileSync(join(root, 'themes', 'ba3a', 'assets', 'ba3a.css'), 'utf8');

const AA_TEXT = 4.5;
const AA_UI = 3;

/** @param {string} path @returns {string} The text of a file, with LF line ends. */
function readText(path) {
  return readFileSync(path, 'utf8').replace(/\r\n?/g, '\n');
}

/** @param {string} file Path inside the built site, with forward slashes. */
function output(file) {
  const path = join(dist, ...file.split('/'));
  assert.ok(existsSync(path), `ba3a.dev/${file} exists in .cache/test-fixture-dist/production (run "npm run test:sites")`);
  // Typography joins words with no-break spaces; the tests compare the words.
  return readText(path).replaceAll(' ', ' ');
}

/** @param {string} text @returns {string} The text as it is in HTML. */
function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** @param {string} html @returns {string} The content of <main>. */
function mainOf(html) {
  const match = /<main id="main">([\s\S]*?)<\/main>/.exec(html);
  assert.ok(match, 'the page has a main element');
  return match[1];
}

/**
 * @typedef {{ slug: string, fields: Record<string, any>, landing: boolean }} Project
 * @returns {Project[]} The projects of the fixture, from their declarations.
 */
function readProjects() {
  return readdirSync(projectsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const fields = parseYaml(readText(join(projectsDir, entry.name, 'project.yaml')));
      return { slug: entry.name, fields, landing: Boolean(fields.landing) };
    });
}

const projects = readProjects();
const featured = projects.filter((project) => project.fields.featured);
const tools = projects.filter((project) => project.fields.kind === 'tool');
const plainTools = tools.filter((project) => !project.landing);
const landingTools = tools.filter((project) => project.landing);
const games = projects.filter((project) => project.fields.kind === 'game');

/** @param {Project[]} list @returns {string[]} The slugs by `order`, then by name. */
function inOrder(list) {
  return [...list]
    .sort(
      (a, b) =>
        (a.fields.order ?? Infinity) - (b.fields.order ?? Infinity) ||
        String(a.fields.name).localeCompare(String(b.fields.name), 'en', { sensitivity: 'base' }),
    )
    .map((project) => project.slug);
}

/**
 * @param {string} html
 * @returns {Array<{ slug: string, name: string, alt: string, pitch: string, kind: string }>} The project cards of a page, in order.
 */
function cardsOf(html) {
  return [...html.matchAll(/<article class="project-card">([\s\S]*?)<\/article>/g)].map(([, card]) => {
    const link = /<a href="\/made\/([^/"]+)\/">([^<]*)<\/a>/.exec(card);
    assert.ok(link, 'a card links to its project');
    return {
      slug: link[1],
      name: link[2],
      alt: /<img [^>]*alt="([^"]*)"/.exec(card)?.[1] ?? '',
      pitch: /<p class="project-pitch">([^<]*)<\/p>/.exec(card)?.[1] ?? '',
      kind: /<span class="project-kind">([^<]*)<\/span>/.exec(card)?.[1] ?? '',
    };
  });
}

/** @param {string} name @returns {string} The name as a heading writes it: the build title-cases it. */
function sameName(name) {
  return name.toLowerCase();
}

test('the fixture has tools with and without a landing page, and a game', () => {
  assert.ok(landingTools.length > 0, 'a tool with a landing page');
  assert.ok(plainTools.length > 0, 'a tool with a plain page');
  assert.ok(games.length > 0, 'a game');
});

test('the site configures projects at /made/ inside its content directory', () => {
  assert.ok(site.projects, 'the site configures projects');
  assert.equal(site.urls.projects, 'made');
  assert.ok(projectsDir.startsWith(site.contentDir), 'the projects are inside the content directory');
});

// --- the projects page and the showcase --------------------------------------

test('/made/ lists the projects by order, then by name, with their name, pitch, kind and alt text', () => {
  const cards = cardsOf(output('made/index.html'));
  assert.deepEqual(cards.map((card) => card.slug), inOrder(projects));
  for (const card of cards) {
    const { fields } = /** @type {Project} */ (projects.find((project) => project.slug === card.slug));
    assert.equal(sameName(card.name), sameName(escapeHtml(fields.name)));
    assert.equal(card.pitch, escapeHtml(fields.pitch));
    assert.equal(card.kind, fields.kind === 'game' ? 'Game' : 'Tool');
    assert.equal(card.alt, escapeHtml(fields.cardAlt));
  }
});

test('the home page showcase lists the featured projects by order, then by name', () => {
  const showcase = /<section class="showcase">([\s\S]*?)<\/section>/.exec(output('index.html'));
  assert.ok(showcase, 'the home page has the showcase');
  assert.deepEqual(cardsOf(showcase[1]).map((card) => card.slug), inOrder(featured));
  assert.match(showcase[1], /<a href="\/made\/">All projects<\/a>/);
});

test('the nav links to the projects page, and every card picture exists', () => {
  assert.match(output('index.html'), /<nav aria-label="Main navigation">[\s\S]*<a href="\/made\/">Projects<\/a>/);
  for (const page of ['made/index.html', 'index.html']) {
    for (const [, src] of output(page).matchAll(/<img src="(\/img\/[^"]+)"/g)) {
      assert.ok(existsSync(join(dist, ...src.split('/').filter(Boolean))), `${src} exists`);
    }
  }
});

// --- every project ------------------------------------------------------------

for (const { slug, fields } of projects) {
  test(`${slug}: a page, a card, a feed, a sitemap entry and a link preview image`, () => {
    const page = output(`made/${slug}/index.html`);
    assert.equal(page.match(/<h1[\s>]/g)?.length, 1, 'one h1');

    assert.ok(cardsOf(output('made/index.html')).some((card) => card.slug === slug), 'a card on /made/');

    const feed = output(`made/${slug}/feed.xml`);
    assert.match(feed, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/);
    assert.ok(feed.includes(`${site.baseUrl}/made/${slug}/feed.xml`));
    assert.ok(feed.toLowerCase().includes(`<title>${sameName(escapeHtml(fields.name))}`), 'the feed is titled with the project name');
    assert.match(page, new RegExp(`<link rel="alternate" type="application/atom\\+xml" title="Feed of [^"]*" href="/made/${slug}/feed\\.xml">`));

    const sitemap = output('sitemap.xml');
    assert.ok(sitemap.includes(`<loc>${site.baseUrl}/made/${slug}/</loc>`), 'a sitemap entry');

    assert.match(page, new RegExp(`<meta property="og:image" content="${site.baseUrl.replace(/\./g, '\\.')}/img/[0-9a-f]+/card-\\d+\\.webp">`));
    assert.ok(page.includes(`<link rel="canonical" href="${site.baseUrl}/made/${slug}/">`));
  });
}

test('the sitemap lists the projects page', () => {
  assert.ok(output('sitemap.xml').includes(`<loc>${site.baseUrl}/made/</loc>`));
});

// --- tools --------------------------------------------------------------------

for (const { slug, fields } of tools) {
  test(`${slug}: a tool page has no game parts`, () => {
    const page = mainOf(output(`made/${slug}/index.html`));
    assert.doesNotMatch(page, /game-page|game-button|game-features|press-kit|project-fact-platforms/);
    assert.match(page, /<span class="project-kind">Tool<\/span>|class="lp-/);
    assert.ok(page.includes(fields.repo), 'the page links the repository');
  });
}

for (const { slug, fields } of plainTools) {
  test(`${slug}: a plain tool page shows its repository, license and text`, () => {
    const page = mainOf(output(`made/${slug}/index.html`));
    assert.match(page, new RegExp(`<div class="project-fact project-fact-repo">\\s*<dt>Source code</dt>\\s*<dd><a href="${fields.repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
    assert.match(page, new RegExp(`<div class="project-fact project-fact-license">\\s*<dt>License</dt>\\s*<dd>${fields.license}</dd>`));
    const text = readText(join(projectsDir, slug, 'index.md'));
    const heading = /^## (.+)$/m.exec(text)?.[1];
    assert.ok(heading, 'the fixture text has a heading');
    assert.match(page, /<div class="project-body">/);
    assert.ok(page.toLowerCase().includes(heading.toLowerCase()), 'the text of the page is on it');
  });
}

for (const { slug } of landingTools) {
  test(`${slug}: a landing tool has a landing page, not a plain page`, () => {
    const page = mainOf(output(`made/${slug}/index.html`));
    assert.match(page, new RegExp(`<div class="landing landing-${slug}"`));
    assert.doesNotMatch(page, /project-body/);
  });
}

// --- games --------------------------------------------------------------------

for (const { slug, fields } of games) {
  const hasStores = Object.values(fields.stores ?? {}).some(Boolean);

  test(`${slug}: a game page with the follow call, and store buttons only for the stores that are set`, () => {
    const page = mainOf(output(`made/${slug}/index.html`));
    assert.match(page, /<div class="game-page" style="/);
    assert.match(page, /<span class="project-kind">Game<\/span>/);
    assert.match(
      page,
      new RegExp(`<a class="game-button game-follow-link" href="/made/${slug}/feed\\.xml">Follow the devlog</a>`),
      'the follow call links to the project feed',
    );
    if (!hasStores) {
      assert.equal(page.match(/class="game-button/g)?.length, 1, 'one button, and it is the call to follow');
      assert.doesNotMatch(page, /itch\.io|store\.steampowered|steamcommunity|game-store|game-buy/i, 'no store button');
    }
    for (const feature of fields.features ?? []) assert.ok(page.includes(`<li>${escapeHtml(feature)}</li>`), `the feature "${feature}"`);
    assert.doesNotMatch(page, /project-fact-repo|project-fact-license/, 'no repository or license fact on a game page without them');
  });

  test(`${slug}: the press kit has a factsheet and downloads`, () => {
    const press = fields.pressKit;
    assert.ok(press, 'the game declares a press kit');
    const page = mainOf(output(`made/${slug}/index.html`));
    const kit = /<section class="press-kit" id="press-kit"[\s\S]*?<\/section>/.exec(page)?.[0];
    assert.ok(kit, 'the page has a press kit');
    assert.match(kit, new RegExp(`<dt>Developer</dt>\\s*<dd>${escapeHtml(press.developer)}</dd>`));
    assert.match(kit, /<dt>Release status<\/dt>/);
    assert.match(kit, new RegExp(`<dt>Platforms</dt>\\s*<dd>${fields.platforms.join(', ')}</dd>`));
    assert.ok(kit.includes(`<p>${escapeHtml(press.shortDescription)}</p>`), 'the short description');
    assert.doesNotMatch(kit, /@|mailto:/, 'no contact address is invented');

    assert.ok(press.logos.length > 0);
    for (const { file } of press.logos) {
      const published = `${slug}-logo-${String(press.logos.findIndex((logo) => logo.file === file) + 1).padStart(2, '0')}${file.slice(file.lastIndexOf('.'))}`;
      assert.ok(kit.includes(`href="/made/${slug}/press-kit/${published}" download="${published}"`), `${published} is offered for download`);
      assert.ok(existsSync(join(dist, 'made', slug, 'press-kit', published)), `${published} is published`);
    }
    // An SVG logo is published exactly as written.
    for (const { file } of press.logos.filter((logo) => logo.file.endsWith('.svg'))) {
      const published = readdirSync(join(dist, 'made', slug, 'press-kit')).find((name) => name.endsWith('.svg'));
      assert.ok(published);
      assert.equal(readFileSync(join(dist, 'made', slug, 'press-kit', published), 'utf8'), readFileSync(join(projectsDir, slug, file), 'utf8'));
    }
  });

  test(`${slug}: the display font is self-hosted, declared with swap and a fallback`, () => {
    assert.ok(fields.displayFont && fields.displayFontFile, 'the game declares a display font');
    const html = output(`made/${slug}/index.html`);
    const face = /<style>\s*@font-face \{([^}]*)\}\s*<\/style>/.exec(html)?.[1];
    assert.ok(face, 'the page declares its font');
    assert.ok(face.includes(`font-family: "${fields.displayFont}"`));
    assert.match(face, new RegExp(`src: url\\("/made/${slug}/display-font-file\\.woff2"\\) format\\("woff2"\\)`));
    assert.match(face, /font-display: swap/);

    const style = /<div class="game-page" style="([^"]*)"/.exec(html)?.[1] ?? '';
    const stack = /--project-font:([^;]*)$/.exec(style.replace(/&quot;/g, '"'))?.[1];
    assert.equal(stack, `"${fields.displayFont}", var(--coffer-font-heading)`, 'the font first, the heading font of the theme as the fallback');
    assert.match(readSchemes(stylesheet).light['--coffer-font-heading'], /sans-serif$/, 'the fallback ends in a generic family');

    assert.doesNotMatch(html, /fonts\.(googleapis|gstatic)\.com/);
    for (const other of projects.filter((project) => project.slug !== slug)) {
      assert.doesNotMatch(output(`made/${other.slug}/index.html`), new RegExp(fields.displayFont), `${other.slug} does not use the font`);
    }
    assert.doesNotMatch(output('index.html'), new RegExp(fields.displayFont));
  });

  test(`${slug}: the published font is the source file, with its license`, () => {
    const source = readFileSync(join(projectsDir, slug, fields.displayFontFile));
    assert.equal(source.subarray(0, 4).toString('latin1'), 'wOF2', 'a woff2 file');
    const built = readFileSync(join(dist, 'made', slug, 'display-font-file.woff2'));
    assert.ok(built.equals(source), 'the output has the file as it is');

    // The page credits the font and links its license, which is published and is an OFL text.
    const credit = /used under the <a href="([^"]+)">SIL Open Font License 1\.1<\/a>/.exec(mainOf(output(`made/${slug}/index.html`)));
    assert.ok(credit, 'the page links the license');
    const license = join(dist, ...credit[1].split('/').filter(Boolean));
    assert.ok(existsSync(license), 'the link target is in the output');
    const text = readText(license);
    assert.match(text, /SIL OPEN FONT LICENSE Version 1\.1/);
    assert.ok(text.includes(fields.displayFont), 'the license names the font');
    assert.equal(text, readText(join(projectsDir, slug, 'OFL-Handjet.txt')), 'the license is the one next to the font');
  });

  // --- the accent colour ------------------------------------------------------

  for (const [scheme, key] of /** @type {const} */ ([
    ['light', 'light'],
    ['dark', 'darkMedia'],
  ])) {
    test(`${slug}: the accent colour is readable and visible on the page in the ${scheme} scheme`, () => {
      const accent = fields.accent;
      assert.match(accent, /^#[0-9a-fA-F]{6}$/);
      const style = /<div class="game-page" style="([^"]*)"/.exec(output(`made/${slug}/index.html`))?.[1] ?? '';
      assert.ok(style.includes(`--project-accent:${accent.toLowerCase()}`), 'the page sets the accent');
      const onAccent = /--project-on-accent:(#[0-9a-f]{3,6})/.exec(style)?.[1];
      assert.ok(onAccent, 'the engine picks a text colour for the buttons');

      const background = readSchemes(stylesheet)[key]['--coffer-bg'];
      const label = contrastRatio(onAccent, accent);
      assert.ok(label >= AA_TEXT, `the label of a button is ${label.toFixed(2)}:1 on the accent, needs ${AA_TEXT}:1`);
      // The line under the heading, the bullets and the borders are non-text elements.
      const line = contrastRatio(accent, background);
      assert.ok(line >= AA_UI, `the accent is ${line.toFixed(2)}:1 on the page background ${background}, needs ${AA_UI}:1`);
    });
  }
}

// --- the stylesheet -----------------------------------------------------------

// Step 17 replaces this test with a check in a browser.
test('the theme turns off synthetic bold on the game page, which has one font face', () => {
  const rule = readRules(stylesheet).find((candidate) => candidate.selector.includes('.game-page h1'));
  assert.ok(rule, 'the stylesheet has a rule for the game page headings');
  assert.equal(rule.declarations['font-synthesis-weight'], 'none');
  assert.ok(rule.selector.includes('.game-page .game-button'));
});
