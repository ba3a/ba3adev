// Rules about the landing pages of the ba3a site and the layout that renders them
// (themes/ba3a/templates/partials/landing.njk, project-tool.njk, assets/landing.css), checked
// on the fixture site: the projects of the fixture that have a landing file, the fixture landing
// file of each (from the folders under fixtures/) and the production build in
// `.cache/test-fixture-dist/production`. `npm run test:sites` builds that output and runs
// `coffer check` on it before these tests start.
//
// Every expected value comes from the fixture: a marker, an item or a layout option of a landing
// file is counted in that file, never written here as a literal, and no sentence of a landing file
// is compared. Rewording a landing file does not change a result; removing the handling of a
// marker or a layout option from the layout does. How the layout treats a value it does not know
// is tested by landing-layout.test.mjs (its `beta` project: unknown `dogfood`, `when`, `brand` and
// `visual` values give the defaults). The `accent` filter of the wrapper is tested by
// landing-accent.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse as parseYaml } from 'yaml';
import { loadConfig } from 'coffer';

import { contrastFailures, readFrontMatter, resolveAccent } from './lib/landing-palette.mjs';
import { hasSectionMarker, landingStyle, sourceHasSectionMarker } from './lib/landing-markup.mjs';
import { readRules } from './lib/wcag.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtureDir = join(root, 'scripts', 'site-test', 'fixtures', 'site');
const dist = join(root, '.cache', 'test-fixture-dist', 'production', 'ba3a.dev');
const themeDir = join(root, 'themes', 'ba3a');
const config = loadConfig({ configPath: join(fixtureDir, 'coffer.yaml') });
const site = /** @type {import('coffer').SiteConfig} */ (config.sites.find((candidate) => candidate.id === 'ba3a.dev'));
const projectsDir = /** @type {string} */ (site.projects?.dir);
const css = readFileSync(join(themeDir, 'assets', 'landing.css'), 'utf8');

/** @param {string} file Path inside the output of ba3a.dev. @returns {string} */
function output(file) {
  const path = join(dist, ...file.split('/'));
  assert.ok(existsSync(path), `ba3a.dev/${file} exists in .cache/test-fixture-dist/production (run "npm run test:sites")`);
  // Typography joins words with no-break spaces; the tests compare the words.
  return readFileSync(path, 'utf8').replace(/\r\n?/g, '\n').replaceAll(' ', ' ');
}

/** @param {string} text @returns {string} The text as it is in HTML attributes. */
function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** @param {string} text @param {RegExp} pattern @returns {number} How many times the pattern matches. */
function count(text, pattern) {
  return text.match(pattern)?.length ?? 0;
}

/**
 * @typedef {{
 *   slug: string, fields: Record<string, any>, page: string, source: string, body: string,
 *   layout: Record<string, any>, accent: any, sections: Map<string, string>,
 * }} Landing
 * @returns {Landing[]} The projects of the fixture that have a landing file, from their declarations.
 */
function readLandings() {
  /** @type {Landing[]} */
  const landings = [];
  for (const entry of readdirSync(projectsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = join(projectsDir, entry.name);
    const fields = parseYaml(readFileSync(join(folder, 'project.yaml'), 'utf8')) ?? {};
    if (!fields.landing) continue;
    const sourcePath = resolve(folder, fields.docs.source.path, fields.landing.file);
    assert.ok(existsSync(sourcePath), `${entry.name}: the landing file ${sourcePath} exists`);
    const source = readFileSync(sourcePath, 'utf8').replace(/\r\n?/g, '\n');
    const frontMatter = readFrontMatter(sourcePath);
    const body = source.replace(/^﻿?---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*\n/, '');
    landings.push({
      slug: entry.name,
      fields,
      page: output(`made/${entry.name}/index.html`),
      source,
      body,
      layout: frontMatter.layout ?? {},
      accent: frontMatter.accent,
      sections: cutSections(body),
    });
  }
  return landings;
}

/** @param {string} body The text of a landing file, without its front matter. @returns {Map<string, string>} The text of each section, by marker name, in source order. */
function cutSections(body) {
  const sections = new Map();
  const pieces = body.split(/^<div class="section-marker" id="([a-z0-9-]+)"><\/div>[ \t]*$/m);
  for (let i = 1; i < pieces.length; i += 2) sections.set(pieces[i], pieces[i + 1]);
  return sections;
}

/** @param {string} page @param {string} name @returns {string} The HTML of one section of the page. */
function part(page, name) {
  const found = new RegExp(`<section id="${name}"[\\s\\S]*?</section>`).exec(page);
  assert.ok(found, `the page has the section ${name}`);
  return found[0];
}

/** @param {string} html @returns {string} The visual column of a section. */
function visualOf(html) {
  const found = /<div class="lp-visual">([\s\S]*?)<\/div>\s*<\/div>\s*<\/section>/.exec(html);
  assert.ok(found, 'the section has a visual column');
  return found[1];
}

const landings = readLandings();
const slugs = new Set(landings.map((landing) => landing.slug));

test('the fixture has landing pages, and they differ in the layout options they set', () => {
  assert.ok(landings.length >= 2, 'at least two projects with a landing file');
  for (const key of ['wordmark', 'when', 'hero', 'dogfood', 'visual', 'strings', 'brand']) {
    assert.ok(landings.some((landing) => key in landing.layout), `a fixture landing file sets layout.${key}`);
  }
  assert.ok(landings.some((landing) => landing.accent), 'a fixture landing file has an accent');
  assert.ok(landings.some((landing) => !landing.accent), 'a fixture landing file has no accent');
  assert.ok(landings.some((landing) => landing.sections.has('faq') && landing.sections.has('how-it-works')));
});

for (const landing of landings) {
  const { slug, fields, page, source, sections, layout } = landing;
  const name = String(fields.name);

  test(`${slug}: one section for each marker, in source order, with the marker name as id, and no marker is left`, () => {
    assert.ok(sections.size > 0);
    assert.deepEqual([...page.matchAll(/<section id="([a-z0-9-]+)" class="lp-section/g)].map((match) => match[1]), [...sections.keys()]);
    assert.equal(hasSectionMarker(page), false);
    assert.equal(sourceHasSectionMarker(source), true, 'the source has markers (the check above sees them)');
  });

  test(`${slug}: one h1, the eyebrows are paragraphs, and every question is a closed <details>`, () => {
    assert.equal(count(page, /<h1[ >]/g), 1);
    assert.equal(count(landing.body.replace(/^```[\s\S]*?^```/gm, ''), /^# /gm), 1, 'one headline in the source');
    assert.equal(count(page, /<h6/g), 0);
    assert.equal(count(page, /<p class="lp-eyebrow">/g), count(landing.body, /^###### /gm), 'an eyebrow for each ###### line of the source');
    const faq = sections.get('faq');
    if (faq === undefined) {
      assert.equal(count(page, /<details/g), 0);
      return;
    }
    const questions = count(faq, /^### /gm);
    assert.ok(questions > 0);
    const html = part(page, 'faq');
    assert.equal(count(html, /<details>/g), questions);
    assert.equal(count(html, /<summary>/g), questions);
    assert.equal(count(html, /<details open/g), 0);
    assert.equal(count(html, /<h3/g), 0, 'a question is a summary, not a heading');
  });

  test(`${slug}: the table of "how it works" becomes cards, and the lists of the other sections become grids and stats`, () => {
    const how = sections.get('how-it-works');
    if (how !== undefined) {
      const rows = how.split('\n').filter((line) => /^\|/.test(line)).length - 2;
      assert.ok(rows > 0);
      const html = part(page, 'how-it-works');
      assert.equal(count(html, /<li class="lp-card">/g), rows);
      assert.equal(count(html, /<p class="lp-gate">/g), rows);
      assert.equal(count(html, /<table/g), 0);
    }
    for (const section of ['features', 'audience']) {
      const text = sections.get(section);
      if (text === undefined) continue;
      assert.equal(count(part(page, section), /<li class="lp-card">/g), count(text, /^- \*\*/gm), `${section}: a card for each item`);
    }
    const dogfood = sections.get('dogfood');
    if (dogfood !== undefined) assert.equal(count(part(page, 'dogfood'), /<li class="lp-stat">/g), count(dogfood, /^- \*\*[^*]+\*\* · /gm), 'dogfood: a figure for each item');
  });

  test(`${slug}: each visual of the layout is the first element of its kind in its section`, () => {
    const kinds = layout.visual ?? {};
    assert.ok(Object.keys(kinds).length > 0);
    for (const [section, kind] of Object.entries(kinds)) {
      if (!sections.has(section)) continue;
      const html = part(page, section);
      assert.match(html, /<div class="lp-wrap lp-two">/, `${section} has two columns`);
      const visual = visualOf(html);
      if (section === 'hero') assert.match(visual, /<div class="lp-term"/, 'the hero visual is the terminal');
      else if (section === 'problem' && kind === 'pre') assert.match(visual, /<div class="lp-term lp-term-plain"[^>]*><pre/);
      else if (section === 'problem' && kind === 'blockquote') assert.match(visual, /<div class="lp-chat"/);
      else if (section === 'timeline') assert.match(visual, /<ul class="lp-timeline">/);
      else assert.match(visual, new RegExp(`<${kind}[ >]`), `${section}: the visual is a <${kind}>`);
    }
  });

  test(`${slug}: the terminal kinds of the layout colour the code of the hero and the dogfood section`, () => {
    for (const [section, option, fallback] of /** @type {const} */ ([['hero', 'hero', 'session'], ['dogfood', 'dogfood', 'gitlog']])) {
      const text = sections.get(section);
      if (text === undefined) continue;
      const kind = layout[option] ?? fallback;
      const html = part(page, section);
      const code = /```[a-z]*\n([\s\S]*?)\n```/.exec(text)?.[1] ?? '';
      const hashes = count(code, /^[0-9a-f]{7} /gm);
      if (kind === 'terminal' || kind === 'gitlog') assert.equal(count(html, /<span class="line"><span class="lp-t-p">\$<\/span> /g), count(code, /^\$ /gm), `${section}: a prompt for each $ line`);
      if (kind === 'gitlog') assert.equal(count(html, /<span class="lp-t-w">[0-9a-f]{7}<\/span> /g), hashes, `${section}: a hash for each commit`);
      if (kind === 'terminal') assert.equal(count(html, /<span class="lp-t-w">[0-9a-f]{7}<\/span>/g), 0, `${section}: no git log colouring`);
      if (kind === 'terminal') assert.equal(count(html, /<span class="lp-t-ok">no failures<\/span>/g), count(code, /no failures/g), `${section}: the success words`);
    }
    // A hero terminal and a dogfood terminal of different kinds exist in the fixture.
    assert.ok(['hero', 'dogfood'].some((option) => option in layout));
  });

  test(`${slug}: the time or span option gives the label of each timeline step`, () => {
    const timeline = sections.get('timeline');
    if (timeline === undefined) return;
    const steps = count(timeline, /^- \*\*/gm);
    const you = count(timeline, /· \*you\* ·/g);
    assert.ok(steps > 0);
    const html = part(page, 'timeline');
    assert.equal(count(html, /<li[ >]/g), steps);
    assert.equal(count(html, /<li class="lp-you">/g), you);
    assert.equal(count(html, /<em class="lp-sr">you<\/em>/g), you);
    if (layout.when === 'span') {
      assert.equal(count(html, /<span class="lp-when">[^<]*<\/span>/g), steps);
      assert.equal(count(html, /<time>/g), 0);
    } else {
      assert.equal(count(html, /<time>[^<]*<\/time>/g), steps);
      assert.equal(count(html, /lp-when/g), 0);
    }
  });

  test(`${slug}: the wordmark and brand options give the top bar`, () => {
    const bar = /<nav class="lp-bar"[\s\S]*?<\/nav>/.exec(page)?.[0] ?? '';
    const brand = /<a class="lp-brand"[\s\S]*?<\/a>/.exec(bar)?.[0] ?? '';
    assert.match(brand, /^<a class="lp-brand" href="#hero">/);
    assert.match(brand, new RegExp(`<img class="lp-logo lp-logo-light[^"]*" src="/assets/${slug}/logo\\.svg"`));
    assert.match(brand, new RegExp(`<img class="lp-logo lp-logo-dark[^"]*" src="/assets/${slug}/logo-dark\\.svg"`));
    if (layout.wordmark === true) {
      assert.equal(count(brand, /lp-logo-wide/g), 2, 'both logos are wide');
      assert.doesNotMatch(brand, /\swidth="32"/);
      assert.ok(brand.includes(`<span class="lp-sr">${name}</span>`), 'the name is for screen readers only');
      assert.doesNotMatch(brand, /lp-accent/);
    } else {
      assert.equal(count(brand, /lp-logo-wide/g), 0);
      assert.equal(count(brand, /\swidth="32" height="32"/g), 2);
      assert.doesNotMatch(brand, /lp-sr/);
      const length = typeof layout.brand === 'number' && layout.brand >= 0 ? layout.brand : 4;
      const expected = length === 0 ? `<span>${name}</span>` : `<span>${name.slice(0, length)}${name.length > length ? `<span class="lp-accent">${name.slice(length)}</span>` : ''}</span>`;
      assert.ok(brand.includes(expected), `the brand is ${expected}`);
    }
  });

  test(`${slug}: the strings of the front matter are the words the layout adds`, () => {
    const strings = layout.strings ?? {};
    assert.ok(Object.keys(strings).length > 0);
    const text = (/** @type {string} */ key) => escapeHtml(String(strings[key]));
    if (strings.terminal_title && sections.has('hero')) assert.ok(part(page, 'hero').includes(`<b>${text('terminal_title')}</b>`));
    if (strings.hero_terminal && sections.has('hero')) assert.ok(part(page, 'hero').includes(`aria-label="${text('hero_terminal')}"`));
    if (strings.dogfood_terminal && sections.has('dogfood')) assert.ok(part(page, 'dogfood').includes(`aria-label="${text('dogfood_terminal')}"`));
    if (strings.problem_terminal && layout.visual?.problem === 'pre') assert.ok(part(page, 'problem').includes(`aria-label="${text('problem_terminal')}"`));
    if (strings.chat && layout.visual?.problem !== 'pre') assert.ok(part(page, 'problem').includes(`aria-label="${text('chat')}"`));
  });

  test(`${slug}: the code of the sections is coloured by the kind of its section`, () => {
    for (const section of ['problem', 'quick-start']) {
      const text = sections.get(section);
      const kind = layout.visual?.[section] ?? 'pre';
      if (text === undefined || kind !== 'pre') continue;
      assert.equal(count(part(page, section), /<span class="lp-t-m">#/g), count(text, /^# /gm), `${section}: a muted comment for each # line`);
    }
    const spec = sections.get('spec-example');
    if (spec !== undefined && (layout.visual?.['spec-example'] ?? 'pre') === 'pre') {
      const headings = count(/```markdown\n([\s\S]*?)\n```/.exec(spec)?.[1] ?? '', /^#+ /gm);
      assert.equal(count(part(page, 'spec-example'), /<span class="line lp-t-p">#/g), headings);
    }
  });

  test(`${slug}: the accent of the front matter is on the wrapper, and a file without accent adds none`, () => {
    const style = landingStyle(page);
    assert.notEqual(style, undefined, 'the page has the wrapper');
    assert.match(page, new RegExp(`<div class="landing landing-${slug}"`));
    if (landing.accent) {
      for (const scheme of /** @type {const} */ (['light', 'dark'])) {
        for (const [key, value] of Object.entries(landing.accent[scheme])) assert.ok(style?.includes(`--accent-${scheme}-${key}:${value}`), `the wrapper has --accent-${scheme}-${key}`);
      }
    } else {
      assert.equal(style, '');
    }
  });

  test(`${slug}: no final <hr>, and the closing line of the file stays`, () => {
    const final = sections.get('final-cta');
    assert.ok(final !== undefined);
    assert.match(final, /\n---\n/, 'the file has a --- line in the last section (the test would not see it otherwise)');
    assert.doesNotMatch(part(page, 'final-cta'), /<hr/);
    assert.doesNotMatch(page, /<hr/, 'no stray rule on the page: the dividers are borders of the sections');
    assert.match(part(page, 'final-cta'), /<p>[^<]+<\/p>\s*<\/div>\s*<\/section>/, 'the last element of the section is the closing paragraph');
  });

  test(`${slug}: the links of the top bar lead to sections, and every id is unique`, () => {
    const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(ids).size, ids.length, 'every id is unique');
    for (const [, target] of page.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(target), `#${target} exists`);
    const bar = /<nav class="lp-bar"[\s\S]*?<\/nav>/.exec(page)?.[0] ?? '';
    const linked = [...bar.matchAll(/class="lp-link" href="#([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(linked, ['how-it-works', 'compare', 'dogfood', 'quick-start'].filter((section) => sections.has(section)));
    assert.ok(linked.length > 0);
  });

  test(`${slug}: the page uses no script of its own and loads nothing from another host`, () => {
    const body = /<section id="[a-z0-9-]+"[\s\S]*<\/section>/.exec(page)?.[0] ?? '';
    assert.ok(body.length > 0);
    assert.doesNotMatch(body, /<script/);
    assert.doesNotMatch(body, /<(?:img|link|source|video|iframe)\b[^>]*(?:src|href)="(?:https?:)?\/\//);
    assert.doesNotMatch(body, /\burl\(\s*["']?(?:https?:)?\/\//);
  });

  test(`${slug}: the page keeps what every project page has: the facts, the feed link and the way back`, () => {
    const repo = String(fields.repo);
    assert.ok(page.includes(`<dd><a href="${repo}" rel="noopener">`), 'the repository in the facts');
    assert.ok(page.includes(`<dd>${fields.license}</dd>`), 'the license in the facts');
    assert.ok(page.includes(`href="/made/${slug}/docs/"`), 'the link to the docs');
    assert.ok(page.includes(`<a rel="alternate" type="application/atom+xml" href="/made/${slug}/feed.xml">`), 'the feed link');
    assert.ok(page.includes('<p class="all-projects"><a href="/made/">'), 'the way back');
  });

  test(`${slug}: the head has the title, the description, the preview image, the stylesheet and the favicons of the brand`, () => {
    assert.ok(page.includes(`<title>${name} | ${site.title}</title>`));
    assert.ok(page.includes(`<meta name="description" content="${escapeHtml(String(fields.pitch))}">`));
    assert.match(page, new RegExp(`<meta property="og:image" content="${site.baseUrl.replace(/[.]/g, '\\.')}/img/[0-9a-f]+/card-1200\\.webp">`));
    assert.match(page, /<link rel="stylesheet" href="\/assets\/landing\.css">/);
    assert.match(page, /<link rel="preload" href="\/assets\/fonts\/inter-latin-wght-normal\.woff2" as="font"/);
    assert.ok(page.includes(`<link rel="icon" href="/assets/${slug}/favicon.ico" sizes="any">`));
    assert.ok(page.includes(`<link rel="icon" href="/assets/${slug}/favicon.svg" type="image/svg+xml">`));
    assert.ok(page.includes(`<link rel="apple-touch-icon" href="/assets/${slug}/apple-touch-icon.png">`));
    for (const file of ['logo.svg', 'logo-dark.svg', 'favicon.svg', 'favicon.ico', 'apple-touch-icon.png']) {
      assert.ok(existsSync(join(dist, 'assets', slug, file)), `assets/${slug}/${file} is published`);
    }
    for (const file of ['inter-latin-wght-normal.woff2', 'jetbrains-mono-latin-wght-normal.woff2', 'OFL-Inter.txt', 'OFL-JetBrains-Mono.txt']) {
      assert.ok(existsSync(join(dist, 'assets', 'fonts', file)), `assets/fonts/${file} is published`);
    }
  });
}

test('the other pages load no landing stylesheet, no landing fonts and have no landing wrapper', () => {
  /** @param {string} dir @returns {string[]} Every HTML file under the folder. */
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : entry.name.endsWith('.html') ? [path] : [];
  });
  let others = 0;
  for (const path of walk(dist)) {
    const html = readFileSync(path, 'utf8');
    const relative = path.slice(dist.length + 1).replaceAll('\\', '/');
    const isLanding = [...slugs].some((slug) => relative === `made/${slug}/index.html`);
    if (isLanding) continue;
    others += 1;
    assert.doesNotMatch(html, /landing\.css/, relative);
    assert.doesNotMatch(html, /inter-latin-wght-normal/, relative);
    assert.doesNotMatch(html, /class="landing /, relative);
    assert.doesNotMatch(html, /lp-section/, relative);
  }
  assert.ok(others > 0);
  // A tool page without a landing file is the engine's own page.
  const plain = output('made/coffer/index.html');
  assert.doesNotMatch(plain, /class="lp-bar"/);
});

// --- the layout ----------------------------------------------------------------

test('project-tool.njk extends the engine\'s own and only overrides the head and the page body', () => {
  const template = readFileSync(join(themeDir, 'templates', 'project-tool.njk'), 'utf8').replace(/\{#[\s\S]*?#\}/g, '');
  assert.match(template.trimStart(), /^\{%-?\s*extends\s+"coffer:project-tool\.njk"\s*-?%\}/);
  const blocks = [...template.matchAll(/\{%-?\s*block\s+([a-z_]+)/g)].map((match) => match[1]);
  assert.deepEqual(blocks, ['head', 'project_header', 'project_body']);
  // Without markers the engine's own page is written: every override is behind the landing flag.
  assert.match(template, /\{% set landing = 'class="section-marker"' in /);
  assert.match(template, /\{% block project_header %\}\{% if not landing %\}\{\{ super\(\) \}\}\{% endif %\}\{% endblock %\}/);
});

test('the stylesheet loads nothing from another host', () => {
  assert.doesNotMatch(css, /https?:\/\//);
  assert.doesNotMatch(css, /@import/);
  assert.doesNotMatch(css, /@font-face[^}]*url\(\s*["']?(?:https?:)?\/\//);
});

// --- the widths ----------------------------------------------------------------
//
// Every rule inside a section sits in the column of .lp-wrap, which is also the frame
// of the header and footer (ba3a-theme.test.mjs). Only the dividers between sections
// are full-bleed.

test('the FAQ column has the standard width, and only the answer text is capped at a reading width', () => {
  const rules = readRules(css);
  const wrapWidth = Number.parseFloat(/** @type {{ declarations: Record<string, string> }} */ (rules.find((rule) => rule.media === null && rule.selector === '.lp-wrap')).declarations['max-width']);
  // No section narrows its .lp-wrap below the standard width (the cards, the visuals and the answers are capped by their own rules).
  for (const rule of rules.filter((candidate) => selectorParts(candidate.selector).some((part) => /\.lp-wrap$/.test(part) && part !== '.lp-wrap'))) {
    if (!('max-width' in rule.declarations)) continue;
    assert.ok(Number.parseFloat(rule.declarations['max-width']) >= wrapWidth, `${rule.selector} is not narrower than .lp-wrap (${wrapWidth}px)`);
  }
  assert.deepEqual(rules.filter((rule) => rule.selector === '.lp-s-faq .lp-wrap'), []);
  const answer = rules.find((rule) => rule.media === null && rule.selector === '.lp-answer p');
  assert.ok(answer, 'the answers have a rule');
  assert.equal(answer.declarations['max-width'], '780px');
  assert.ok(Number.parseFloat(answer.declarations['max-width']) <= 780);
  // The question rows fill the column: the details are not capped.
  assert.ok(rules.every((rule) => !/^\.lp-s-faq details\b/.test(rule.selector) || !('max-width' in rule.declarations)));
});

test('the closing line of the final call to action is styled without the <hr>', () => {
  const rules = readRules(css);
  assert.deepEqual(rules.filter((rule) => /hr\b/.test(rule.selector)), [], 'no rule styles an <hr> any more');
  const closing = rules.find((rule) => rule.media === null && rule.selector === '.lp-s-final-cta .lp-wrap > p:last-child');
  assert.ok(closing, 'the closing paragraph is the last child of the section');
  assert.equal(closing.declarations.margin, '56px 0 0');
});

test('the comparison table is two tables (head and body) with fixed columns of the same widths, so they line up', () => {
  const all = readRules(css).filter((rule) => rule.media === null);
  /** @param {string} part @returns {Record<string, string>} The declarations of the rules whose selector list holds `part`. */
  const declared = (part) => Object.assign({}, ...all.filter((rule) => selectorParts(rule.selector).includes(part)).map((rule) => rule.declarations));
  for (const part of ['.lp-s-compare thead', '.lp-s-compare tbody']) {
    assert.equal(declared(part)['table-layout'], 'fixed', `${part} has fixed columns`);
    assert.equal(declared(part).display, 'table', `${part} is laid out on its own`);
  }
  // Each column has one width for the head cell and the body cell.
  for (const column of [':first-child', ':nth-child(2)', ':nth-child(3)']) {
    const head = declared(`.lp-s-compare th${column}`).width;
    assert.match(head ?? '', /^\d+%$/, `the head cell of column ${column} has a percentage width`);
    assert.equal(declared(`.lp-s-compare td${column}`).width, head, `the body cell of column ${column} is as wide as its head cell`);
  }
  const total = [':first-child', ':nth-child(2)', ':nth-child(3)'].reduce((sum, column) => sum + Number.parseFloat(declared(`.lp-s-compare th${column}`).width), 0);
  assert.equal(total, 100, 'the three columns add up to the whole table');
});

/** @param {string} selectors @returns {string[]} */
function selectorParts(selectors) {
  return selectors.split(',').map((part) => part.trim());
}

// --- contrast ------------------------------------------------------------------

const rules = readRules(css);
/** @param {string | null} media @param {string} selector @returns {Record<string, string>} */
function tokens(media, selector) {
  // The tokens are in the rule of the selector that declares --bg; the selector may have another rule for the frame.
  const found = rules.filter((rule) => rule.media === media && rule.selector === selector && '--bg' in rule.declarations);
  assert.equal(found.length, 1, `one token rule "${selector}"${media ? ` in @media ${media}` : ''}`);
  return found[0].declarations;
}

const baseTokens = tokens(null, '.landing');
const darkOverrides = tokens('(prefers-color-scheme: dark)', ':root:not([data-theme="light"]) .landing');
const darkChoiceOverrides = tokens(null, ':root[data-theme="dark"] .landing');

test('the dark scheme is the same under the system preference and under the switch', () => {
  assert.deepEqual(darkOverrides, darkChoiceOverrides);
});

test('landing.css has no palette of one project', () => {
  assert.deepEqual(rules.filter((rule) => /landing-[a-z]/.test(rule.selector) && Object.keys(rule.declarations).some((name) => name.startsWith('--'))), []);
});

/** @type {Array<[string, any]>} The palettes to check: the default one (a landing without accent) and the accent of each fixture file. */
const palettes = [['default', undefined], ...landings.filter((landing) => landing.accent).map((landing) => /** @type {[string, any]} */ ([landing.slug, landing.accent]))];
for (const [label, accent] of palettes) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`${label}, ${scheme}: every text colour has AA contrast on the surfaces it is used on`, () => {
      const resolved = resolveAccent(scheme === 'dark' ? { ...baseTokens, ...darkChoiceOverrides } : baseTokens, accent, scheme);
      assert.deepEqual(contrastFailures(resolved), [], `${label} ${scheme}`);
    });
  }
}
