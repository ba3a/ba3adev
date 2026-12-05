// Assertions about the theme of ba3a.dev (themes/ba3a), on the fixture site. `npm run test:sites`
// builds the fixture into `.cache/test-fixture-dist/production` first; these tests read the theme
// sources, the engine's templates and that output. Every colour used in the contrast checks is read
// from the theme's own stylesheet, theme.yaml and logo files.
//
// The layout of the theme (the frame, the rules between posts, the footer, whole posts, the
// contents, the print layout, the landing pages) is checked in a browser: see scripts/layout-test/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';
import { parse as parseYaml } from 'yaml';
import { CARD_HEIGHT, CARD_WIDTH, createCardMaker, loadConfig } from 'coffer';

import { listPages, mainOf, readManifest } from './lib/full-posts.mjs';
import { contrastRatio, readRules, readSchemes } from './lib/wcag.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtureDir = join(root, 'scripts', 'site-test', 'fixtures', 'site');
const dist = join(root, '.cache', 'test-fixture-dist', 'production');
const themeDir = join(root, 'themes', 'ba3a');
const engineTheme = join(root, 'node_modules', 'coffer', 'theme');
const config = loadConfig({ configPath: join(fixtureDir, 'coffer.yaml') });
const site = /** @type {import('coffer').SiteConfig} */ (config.sites.find((candidate) => candidate.id === 'ba3a.dev'));

const AA_TEXT = 4.5;
const AA_UI = 3;
const blog = site.blogs[0];

/**
 * @param {string} siteId
 * @param {string} file Path inside the site's output, with forward slashes.
 * @returns {string}
 */
function output(siteId, file) {
  const path = join(dist, siteId, ...file.split('/'));
  assert.ok(existsSync(path), `${siteId}/${file} exists in .cache/test-fixture-dist/production (run "npm run test:sites")`);
  return readFileSync(path, 'utf8');
}

/**
 * @param {string} directory
 * @returns {string[]} Paths below `directory`, relative to it, with forward slashes.
 */
function listFiles(directory) {
  /** @type {string[]} */
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...listFiles(full).map((name) => `${entry.name}/${name}`));
    else found.push(entry.name);
  }
  return found.sort();
}

const stylesheet = readFileSync(join(themeDir, 'assets', 'ba3a.css'), 'utf8');

/** The header element of a page. */
function headerOf(html) {
  const match = /<header class="site-header">([\s\S]*?)<\/header>/.exec(html);
  assert.ok(match, 'the page has the site header');
  return match[1];
}

test('ba3a.dev: every post on the blog index, a tag page and a series page is a list item with a body, and the home list has none', () => {
  const manifest = readManifest(join(dist, 'ba3a.dev'));
  const pages = listPages(manifest, site.blogs);
  assert.ok(pages.some((page) => page.type === 'blog-index'), 'the blog index is checked');
  assert.ok(pages.some((page) => page.type === 'tag'), 'a tag page is checked');
  assert.ok(pages.some((page) => manifest.series.some((entry) => entry.url === page.url)), 'a series page is checked');
  for (const page of pages) {
    const main = mainOf(output('ba3a.dev', page.file));
    const items = main.split('<li class="post-item">').slice(1);
    assert.equal(items.length, page.posts.length, `${page.url} lists every post`);
    // The body is a direct child of the item, after the series part (series pages), the title, the meta line, the
    // tags and the preview banner, and nothing wraps it.
    const head = /^\s*(?:<p class="series-part">[^<]*<\/p>\s*)?<h2><a [^>]*>[^<]*<\/a><\/h2>\s*<p class="post-meta">[\s\S]*?<\/p>\s*(?:<ul class="post-tags"[\s\S]*?<\/ul>\s*)?(?:<p class="preview-note[^>]*>[^<]*<\/p>\s*)?<div class="post-body">/;
    for (const item of items) assert.match(item, head, `${page.url}: the item is title, meta line, tags and then the body`);
    assert.ok(main.includes('<ol class="post-list">'), `${page.url} has the list`);
  }
  const home = output('ba3a.dev', 'index.html');
  assert.match(home, /<li class="post-item">/);
  assert.doesNotMatch(home, /class="post-body"/, 'the home list has no body, so the full-post rules do not apply');
});

// --- the contrast helper ------------------------------------------------------

test('the contrast helper follows WCAG 2.x', () => {
  assert.equal(contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(contrastRatio('#fff', '#fff'), 1);
  // #767676 on white is the darkest grey that still reaches 4.5:1; #777777 does not.
  assert.ok(contrastRatio('#767676', '#ffffff') >= AA_TEXT);
  assert.ok(contrastRatio('#777777', '#ffffff') < AA_TEXT);
  assert.equal(contrastRatio('#123456', '#abcdef'), contrastRatio('#abcdef', '#123456'));
});

// --- what the theme directory contains ---------------------------------------

test('the theme directory holds only styles, fonts, templates, UI strings, the card, the brand pictures and documentation', () => {
  const allowed = [
    /^README\.md$/,
    /^theme\.yaml$/,
    /^card\.svg\.njk$/,
    /^templates\/base\.njk$/,
    // The landing layout (see landing-page.test.mjs).
    /^templates\/project-tool\.njk$/,
    /^templates\/partials\/landing(-facts|-accent)?\.njk$/,
    /^i18n\/en\.yaml$/,
    /^assets\/landing\.css$/,
    /^assets\/brand\/[a-z0-9-]+\.(svg|png|ico)$/, // the logo and favicons of the site, generated by scripts/make-ba3a-brand.mjs
    /^assets\/ba3a\.css$/,
    /^assets\/fonts\/[a-z0-9-]+\.woff2$/,
    /^assets\/fonts\/OFL\.txt$/,
    /^assets\/fonts\/OFL-(Inter|JetBrains-Mono)\.txt$/, // the licenses of the fonts of the landing layout
    /^assets\/fonts\/OFL-Handjet\.txt$/, // the license of the Handjet font of the Faultory page, published with the theme
    /^fonts\/[A-Za-z0-9-]+\.ttf$/,
    /^fonts\/OFL\.txt$/,
  ];
  for (const file of listFiles(themeDir)) {
    assert.ok(
      allowed.some((pattern) => pattern.test(file)),
      `themes/ba3a/${file} is not an expected kind of theme file`,
    );
  }
  for (const required of ['templates/base.njk', 'assets/ba3a.css', 'theme.yaml', 'card.svg.njk', 'README.md']) {
    assert.ok(existsSync(join(themeDir, required)), `themes/ba3a/${required} exists`);
  }
});

test('the theme templates only extend the engine and override its blocks', () => {
  const templatesDir = join(themeDir, 'templates');
  const engineTemplatesDir = join(engineTheme, 'templates');
  const engineTemplates = listFiles(engineTemplatesDir);
  const engineLines = new Set(
    engineTemplates.flatMap((name) =>
      readFileSync(join(engineTemplatesDir, name), 'utf8')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length >= 60),
    ),
  );

  // The landing layout (project-tool.njk and partials/) has its own test, in landing-page.test.mjs.
  for (const name of listFiles(templatesDir).filter((file) => !file.startsWith('partials/') && file !== 'project-tool.njk')) {
    const source = readFileSync(join(templatesDir, name), 'utf8');
    assert.ok(engineTemplates.includes(name), `${name} replaces an engine template`);
    assert.match(
      source.replace(/\{#[\s\S]*?#\}/g, '').trimStart(),
      new RegExp(`^\\{%-?\\s*extends\\s+"coffer:${name.replace('.', '\\.')}"\\s*-?%\\}`),
      `${name} starts by extending the engine's own ${name}`,
    );

    const engineBlocks = new Set(
      [...readFileSync(join(engineTemplatesDir, name), 'utf8').matchAll(/\{%-?\s*block\s+([a-z_]+)/g)].map((m) => m[1]),
    );
    const blocks = [...source.matchAll(/\{%-?\s*block\s+([a-z_]+)/g)].map((m) => m[1]);
    assert.ok(blocks.length > 0, `${name} overrides at least one block`);
    for (const block of blocks) assert.ok(engineBlocks.has(block), `${name}: block "${block}" exists in the engine's ${name}`);
    // The navigation is the point of the theme; the head only adds the stylesheet and the font.
    assert.ok(blocks.includes('nav'), 'the nav block of the header is overridden');
    assert.deepEqual(
      blocks.filter((block) => !['head', 'footer', 'nav'].includes(block)),
      [],
      `${name} overrides no block besides head, footer and nav`,
    );
    const footer = /\{%-?\s*block footer\s*-?%\}([\s\S]*?)\{%-?\s*endblock/.exec(source);
    assert.ok(footer && /\{\{\s*super\(\)/.test(footer[1]), 'the footer block keeps the engine footer with super()');
    const head = /\{%-?\s*block head\s*-?%\}([\s\S]*?)\{%-?\s*endblock/.exec(source);
    assert.ok(head && /\{\{\s*super\(\)\s*\}\}/.test(head[1]), 'the head block keeps the engine head with super()');

    for (const line of source.split('\n').map((text) => text.trim())) {
      assert.ok(!engineLines.has(line), `${name} copies a long line of an engine template: ${line}`);
    }
  }
});

test('the card template is the theme\'s own and is not a copy of the engine\'s', () => {
  const own = readFileSync(join(themeDir, 'card.svg.njk'), 'utf8');
  const engine = readFileSync(join(engineTheme, 'card.svg.njk'), 'utf8');
  assert.notEqual(own, engine);
  assert.match(own, /\{\{\s*titleLines|\{%\s*for line in titleLines/);
});

test('no theme file hard-codes a font host or a script', () => {
  for (const name of ['assets/ba3a.css', 'templates/base.njk', 'card.svg.njk']) {
    const source = readFileSync(join(themeDir, name), 'utf8');
    assert.doesNotMatch(source, /@import/, `${name} has no @import`);
    assert.doesNotMatch(source, /fonts\.(googleapis|gstatic)\.com|https?:\/\/(?!www\.w3\.org)/, `${name} names no external host`);
    assert.doesNotMatch(source, /<script/i, `${name} adds no script`);
  }
});

// --- the stylesheet, colours and contrast -------------------------------------

const CORE_VARIABLES = [
  '--coffer-bg',
  '--coffer-text',
  '--coffer-muted',
  '--coffer-accent',
  '--coffer-border',
  '--coffer-code-bg',
  '--coffer-code-fg',
];

test('the colours are set in the four places of the engine stylesheet, for light and dark', () => {
  const { light, darkMedia, darkChoice, lightChoice } = readSchemes(stylesheet);
  for (const variable of [...CORE_VARIABLES, '--ba3a-control-border']) {
    for (const [name, scheme] of Object.entries({ light, darkMedia, darkChoice, lightChoice })) {
      assert.match(scheme[variable] ?? '', /^#[0-9a-f]{6}$/i, `${variable} is a hex colour in ${name}`);
    }
  }
  assert.deepEqual(darkChoice, darkMedia, 'the dark colours are the same for the system setting and for the switch');
  const colourOnly = (/** @type {Record<string, string>} */ scheme) =>
    Object.fromEntries(Object.entries(scheme).filter(([name]) => !name.startsWith('--coffer-font')));
  assert.deepEqual(lightChoice, colourOnly(light), 'the light colours are the same on :root and when light is chosen');
  assert.equal(darkMedia['color-scheme'], 'dark');
  assert.equal(light['color-scheme'], 'light');
  for (const variable of ['--coffer-bg', '--coffer-text', '--coffer-accent']) {
    assert.notEqual(light[variable], darkMedia[variable], `${variable} differs between light and dark`);
  }
  assert.ok(
    readRules(stylesheet).some((rule) => rule.media === '(prefers-color-scheme: dark)'),
    'dark colours are applied through prefers-color-scheme',
  );
});

for (const [scheme, key] of /** @type {const} */ ([
  ['light', 'light'],
  ['dark', 'darkMedia'],
])) {
  test(`WCAG AA contrast of every colour pair in the ${scheme} scheme`, () => {
    const colours = readSchemes(stylesheet)[key];
    const bg = colours['--coffer-bg'];
    const codeBg = colours['--coffer-code-bg'];
    /** @type {Array<[string, string, string, number]>} foreground, background, use, minimum ratio */
    const pairs = [
      [colours['--coffer-text'], bg, 'body text', AA_TEXT],
      [colours['--coffer-muted'], bg, 'muted text (dates, footer, quotes)', AA_TEXT],
      [colours['--coffer-accent'], bg, 'links', AA_TEXT],
      [colours['--coffer-bg'], colours['--coffer-accent'], 'text on an accent button (the engine sets the page background on it)', AA_TEXT],
      [colours['--coffer-code-fg'], codeBg, 'code', AA_TEXT],
      [colours['--coffer-text'], codeBg, 'inline code', AA_TEXT],
      [colours['--coffer-muted'], codeBg, 'muted text on a code background', AA_TEXT],
      [colours['--coffer-accent'], codeBg, 'a link on a code background', AA_TEXT],
      [colours['--coffer-accent'], bg, 'focus outline and skip link border (non-text)', AA_UI],
      [colours['--ba3a-control-border'], bg, 'border of buttons and the search field (non-text)', AA_UI],
      [colours['--ba3a-control-border'], codeBg, 'border of a control on a code background (non-text)', AA_UI],
    ];
    for (const [foreground, background, use, minimum] of pairs) {
      const ratio = contrastRatio(foreground, background);
      assert.ok(ratio >= minimum, `${use}: ${foreground} on ${background} is ${ratio.toFixed(2)}:1, needs ${minimum}:1 (${scheme})`);
    }
  });
}

test('print always uses the engine\'s black on white, whatever scheme the reader chose', () => {
  const print = readRules(stylesheet).filter((rule) => rule.media === 'print');
  assert.ok(print.length > 0, 'the stylesheet has a print rule');
  const declared = Object.assign({}, ...print.map((rule) => rule.declarations));
  assert.equal(declared['--coffer-bg'], '#ffffff');
  assert.ok(contrastRatio(declared['--coffer-text'], declared['--coffer-bg']) >= AA_TEXT);
  assert.ok(print.some((rule) => /:root\[data-theme\]/.test(rule.selector)));
});

test('the card colours of theme.yaml have enough contrast', () => {
  const colours = /** @type {{ accent: string, card: Record<string, string> }} */ (
    parseYaml(readFileSync(join(themeDir, 'theme.yaml'), 'utf8'))
  );
  const { background, text, mutedText } = colours.card;
  assert.ok(contrastRatio(text, background) >= AA_TEXT, 'the page title on the card');
  assert.ok(contrastRatio(mutedText, background) >= AA_TEXT, 'the site title on the card');
  assert.ok(contrastRatio(colours.accent, background) >= AA_UI, 'the accent bars on the card');
});

// --- fonts --------------------------------------------------------------------

test('the heading font is a real woff2 under the SIL OFL, with its license next to it', () => {
  const fontsDir = join(themeDir, 'assets', 'fonts');
  const woff2 = readdirSync(fontsDir).filter((name) => name.endsWith('.woff2'));
  assert.ok(
    woff2.some((name) => /-latin-\d/.test(name)) && woff2.some((name) => /-latin-ext-\d/.test(name)),
    'the heading font has a latin and a latin-ext subset',
  );
  let total = 0;
  for (const name of woff2) {
    const bytes = readFileSync(join(fontsDir, name));
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2', `${name} starts with the woff2 signature`);
    total += bytes.length;
  }
  assert.ok(total < 150 * 1024, `the web fonts weigh ${total} bytes, under 150 KB`);

  for (const dir of [fontsDir, join(themeDir, 'fonts')]) {
    const license = readFileSync(join(dir, 'OFL.txt'), 'utf8');
    assert.match(license, /^Copyright 20\d\d /);
    assert.match(license, /SIL OPEN FONT LICENSE Version 1\.1/);
    assert.match(license, /Permission is hereby granted, free of charge/);
  }
  assert.equal(
    readFileSync(join(fontsDir, 'OFL.txt'), 'utf8'),
    readFileSync(join(themeDir, 'fonts', 'OFL.txt'), 'utf8'),
  );

  const ttf = readFileSync(join(themeDir, 'fonts', 'Manrope-Bold.ttf'));
  assert.equal(ttf.readUInt32BE(0), 0x00010000, 'the card font is a TrueType file');
});

test('the stylesheet declares the web font with swap and a fallback stack, from files that exist', () => {
  const faces = readRules(stylesheet).filter((rule) => rule.selector === '@font-face');
  assert.ok(faces.length >= 2);
  for (const face of faces) {
    assert.equal(face.declarations['font-display'], 'swap');
    assert.ok(face.declarations['font-family']);
    assert.ok(face.declarations['font-weight']);
    assert.ok(face.declarations['unicode-range']);
    const url = /url\(\s*"?([^")]+)"?\s*\)\s*format\("woff2"\)/.exec(face.declarations.src);
    assert.ok(url, 'the source is a woff2 file');
    assert.ok(!/^[a-z]+:|^\//.test(url[1]), 'the address is relative to the stylesheet');
    assert.ok(existsSync(join(themeDir, 'assets', url[1])), `${url[1]} exists`);
  }
  const { light } = readSchemes(stylesheet);
  const family = faces[0].declarations['font-family'].replace(/["']/g, '');
  assert.ok(light['--coffer-font-heading'].replace(/["']/g, '').startsWith(`${family}, `), 'the heading font stack starts with the declared family');
  assert.match(light['--coffer-font-heading'], /sans-serif$/, 'and ends with a fallback');
});

// --- the built site -----------------------------------------------------------

test('ba3a.dev: pages load the theme stylesheet after the engine\'s and preload the heading font', () => {
  for (const file of ['index.html', 'devlog/index.html', '404.html', 'devlog/search/index.html']) {
    const html = output('ba3a.dev', file);
    const engineAt = html.indexOf('<link rel="stylesheet" href="/assets/coffer.css">');
    const themeAt = html.indexOf('<link rel="stylesheet" href="/assets/ba3a.css">');
    assert.ok(engineAt > 0, `${file} loads the engine stylesheet`);
    assert.ok(themeAt > engineAt, `${file} loads the theme stylesheet after it`);
    const preload = /<link rel="preload" href="(\/assets\/fonts\/[^"]+\.woff2)" as="font" type="font\/woff2" crossorigin>/.exec(html);
    assert.ok(preload, `${file} preloads a heading font`);
    assert.ok(existsSync(join(dist, 'ba3a.dev', ...preload[1].split('/').filter(Boolean))), `${preload[1]} is in the output`);
    assert.match(html, /<html lang="en">/);
  }
});

test('ba3a.dev: the built stylesheet and fonts are the theme\'s files', () => {
  assert.equal(output('ba3a.dev', 'assets/ba3a.css'), stylesheet);
  for (const name of readdirSync(join(themeDir, 'assets', 'fonts'))) {
    const built = join(dist, 'ba3a.dev', 'assets', 'fonts', name);
    assert.ok(existsSync(built), `assets/fonts/${name} is in the output`);
    assert.deepEqual(readFileSync(built), readFileSync(join(themeDir, 'assets', 'fonts', name)));
  }
  const engineCss = readFileSync(join(engineTheme, 'assets', 'coffer.css'), 'utf8');
  assert.equal(output('ba3a.dev', 'assets/coffer.css'), engineCss, 'the engine stylesheet is untouched');
});

test('ba3a.dev: the compact header has the wordmark, the navigation and the engine\'s theme switch', () => {
  const html = output('ba3a.dev', 'index.html');
  assert.match(html, /<a class="skip-link" href="#main">Skip to content<\/a>/);
  const header = headerOf(html);
  assert.ok(/<a class="site-title"[^>]* href="\/"[^>]*>/.test(header) && header.includes(`>${site.title}</a>`), 'the wordmark is the site name and links home');
  assert.match(header, /<nav aria-label="Main navigation">/);
  const links = [...header.matchAll(/<nav[\s\S]*?<\/nav>/g)].flatMap(([nav]) =>
    [...nav.matchAll(/<a\b([^>]*)href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [m[3], m[2]]),
  );
  const expected = [
    ...(site.projects ? [['Projects', `/${site.urls.projects}/`]] : []),
    ['Devlog', '/devlog/'],
    ['CV', '/cv/'],
    ['Search', '/devlog/search/'],
  ];
  assert.deepEqual(links, expected);
  assert.ok(!links.some(([label]) => label === 'Home'), 'the wordmark is the link home');
  assert.match(header, /<button type="button" class="theme-switch" data-theme-toggle /, 'the engine\'s theme switch is kept');
  assert.match(header, /data-label-dark="Theme: Dark"/);
  assert.equal(header.match(/<nav\b/g)?.length, 1);
  // Every link of the header goes to a page that exists in the output.
  for (const [, href] of links) {
    assert.ok(existsSync(join(dist, 'ba3a.dev', ...href.split('/').filter(Boolean), 'index.html')), `${href} exists`);
  }
});

test('ba3a.dev: the Projects link follows the site\'s project configuration', () => {
  const header = headerOf(output('ba3a.dev', 'index.html'));
  const hasLink = header.includes('>Projects</a>');
  assert.equal(hasLink, site.projects !== null, 'a Projects link exists exactly when the site has projects');
});

test('ba3a.dev has projects, so its navigation leads with the Projects link to the projects page', () => {
  assert.ok(site.projects, 'the site configures projects');
  const header = headerOf(output('ba3a.dev', 'index.html'));
  assert.match(header, /<nav aria-label="Main navigation">\s*<ul>\s*<li><a href="\/made\/">Projects<\/a><\/li>/);
  assert.ok(existsSync(join(dist, 'ba3a.dev', 'made', 'index.html')), 'the projects page exists');
});

test('ba3a.dev: the current section is marked in the navigation', () => {
  const devlog = headerOf(output('ba3a.dev', 'devlog/index.html'));
  assert.match(devlog, /<a href="\/devlog\/" aria-current="page">Devlog<\/a>/);
  assert.doesNotMatch(devlog, /<a href="\/devlog\/search\/" aria-current/);
  const home = headerOf(output('ba3a.dev', 'index.html'));
  assert.doesNotMatch(home, /aria-current/, 'no section is current on the home page');
});

test('ba3a.dev: the header has no inline style or script of its own', () => {
  const header = headerOf(output('ba3a.dev', 'index.html'));
  assert.doesNotMatch(header, /style=|<script/);
});

test('my.ba3a.dev does not use the ba3a.dev theme: nothing of it leaks into the other site', () => {
  const html = output('my.ba3a.dev', 'index.html');
  assert.doesNotMatch(html, /ba3a\.css|Manrope|manrope/);
  assert.ok(!existsSync(join(dist, 'my.ba3a.dev', 'assets', 'ba3a.css')));
  assert.ok(!existsSync(join(dist, 'my.ba3a.dev', 'assets', 'fonts', 'manrope-latin-700.woff2')));
});

// --- title cards --------------------------------------------------------------

test('the theme card renders at the right size in the theme colours, even for a long title', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'ba3a-card-'));
  try {
    const maker = createCardMaker({ themeDir, cacheDir, siteTitle: site.title });
    const colours = /** @type {{ accent: string, card: Record<string, string> }} */ (
      parseYaml(readFileSync(join(themeDir, 'theme.yaml'), 'utf8'))
    );
    const title =
      'A very long title about building a static site engine, a media store and a devlog that keeps going well past three lines of text';
    const card = maker.make(title);
    const { data, info } = await sharp(card.file).raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, CARD_WIDTH);
    assert.equal(info.height, CARD_HEIGHT);
    /** @type {(x: number, y: number) => string} */
    const pixel = (x, y) => {
      const at = (y * info.width + x) * info.channels;
      return `#${[0, 1, 2].map((i) => data[at + i].toString(16).padStart(2, '0')).join('')}`;
    };
    assert.equal(pixel(CARD_WIDTH - 40, 300), colours.card.background.toLowerCase(), 'the background');
    assert.equal(pixel(8, 300), colours.accent.toLowerCase(), 'the accent bar');

    // Nothing is drawn in the right-hand margin: the title wrapped or shrank to fit.
    let drawn = 0;
    for (let y = 0; y < CARD_HEIGHT; y += 1) {
      for (let x = CARD_WIDTH - 60; x < CARD_WIDTH; x += 1) {
        if (pixel(x, y) !== colours.card.background.toLowerCase()) drawn += 1;
      }
    }
    assert.equal(drawn, 0, 'the right-hand margin of the card stays empty');
  } finally {
    rmSync(cacheDir, { recursive: true, force: true });
  }
});

test('the theme asset and font files have sane sizes', () => {
  for (const file of listFiles(themeDir)) {
    const size = statSync(join(themeDir, ...file.split('/'))).size;
    assert.ok(size < 200 * 1024, `${relative(root, join(themeDir, file))} is ${size} bytes`);
  }
});

// --- the brand pictures ------------------------------------------------------

test('ba3a.dev: pages declare the favicons, and the files are in the output', () => {
  for (const file of ['index.html', '404.html', 'devlog/index.html']) {
    const html = output('ba3a.dev', file);
    const ico = html.indexOf('<link rel="icon" href="/assets/brand/favicon.ico" sizes="any">');
    const svg = html.indexOf('<link rel="icon" href="/assets/brand/favicon.svg" type="image/svg+xml">');
    assert.ok(ico > 0, `${file} links the .ico`);
    assert.ok(svg > ico, `${file} links the SVG icon after the .ico, so browsers that read SVG pick the SVG`);
    assert.ok(html.includes('<link rel="apple-touch-icon" href="/assets/brand/apple-touch-icon.png">'), `${file} links the apple touch icon`);
  }
  for (const name of listFiles(join(themeDir, 'assets', 'brand'))) {
    const built = join(dist, 'ba3a.dev', 'assets', 'brand', name);
    assert.ok(existsSync(built), `assets/brand/${name} is in the output`);
    assert.deepEqual(readFileSync(built), readFileSync(join(themeDir, 'assets', 'brand', name)));
  }
});

test('a landing page links the favicons of its project only, never two sets', () => {
  const slugs = readdirSync(join(dist, 'ba3a.dev', 'made'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dist, 'ba3a.dev', 'assets', entry.name, 'favicon.svg')))
    .map((entry) => entry.name);
  assert.ok(slugs.length > 0, 'the fixture has a landing page with its own favicons');
  for (const slug of slugs) {
    const html = output('ba3a.dev', `made/${slug}/index.html`);
    assert.match(html, new RegExp(`<link rel="icon" href="/assets/${slug}/favicon\\.svg"`));
    assert.ok(!html.includes('/assets/brand/'), `${slug}: no favicon of the site`);
    assert.equal(html.match(/<link rel="icon"/g)?.length, 2, `${slug}: the .ico and the SVG of the project`);
  }
});

test('the logo colours, read from the logo files, contrast with the page and with each other', () => {
  const { light, darkMedia } = readSchemes(stylesheet);
  const brand = join(themeDir, 'assets', 'brand');
  /** @param {string} name @param {string} element @returns {string} */
  const fill = (name, element) => {
    const found = new RegExp(`<${element}\\b[^>]*\\bfill="(#[0-9a-fA-F]{6})"`).exec(readFileSync(join(brand, name), 'utf8'));
    assert.ok(found, `${name} has a <${element}> with a hex fill`);
    return found[1];
  };
  const tile = fill('logo.svg', 'rect');
  const mark = fill('logo.svg', 'path');
  assert.equal(fill('logo-dark.svg', 'path').toLowerCase(), mark.toLowerCase(), 'the dark logo is the bare mark of the light logo');
  assert.ok(contrastRatio(mark, darkMedia['--coffer-bg']) >= AA_UI, 'the mark on the dark page');
  assert.ok(contrastRatio(tile, light['--coffer-bg']) >= AA_UI, 'the tile on the light page');
  assert.ok(contrastRatio(mark, tile) >= AA_UI, 'the mark on the tile');
});

// --- the credit line ---------------------------------------------------------

test('ba3a.dev: the credit in the footer of every page links "coffer" to its page', () => {
  const root = join(dist, 'ba3a.dev');
  const pages = listFiles(root).filter((file) => file.endsWith('.html'));
  assert.ok(pages.length > 0);
  let credits = 0;
  for (const page of pages) {
    const html = readFileSync(join(root, ...page.split('/')), 'utf8');
    if (!html.includes('<footer class="site-footer">')) continue;
    credits += 1;
    assert.ok(
      html.includes('<p class="credit">Built with <a href="/made/coffer/">coffer</a></p>'),
      `${page}: the credit is "Built with coffer" with a link on "coffer"`,
    );
    assert.ok(!html.includes('Built with coffer'), `${page}: no unlinked credit`);
  }
  assert.ok(credits >= 10, `${credits} pages carry the credit`);
});
