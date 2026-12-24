// Layout of the pages of the ba3a theme that need their own checks, in a browser: the landing
// page, a post with a table of contents, the documentation pages and the game page. It serves the
// production build of the fixture site (built by scripts/lib/fixture-build.mjs) and measures boxes and
// computed styles at 375 and 1280 px. It compares no pixels.
//
// It also saves one full-page screenshot of each type of page of the fixture to
// .cache/layout-screenshots/, for a reviewer to look at. The screenshots are not compared.
//
// It needs a Chromium-based browser (see lib/browser.mjs); without one the tests fail.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse as parseYaml } from 'yaml';
import { CONFIG_FILE_NAME, MANIFEST_FILE_NAME, loadConfig, startServer } from 'coffer';
import { chromium } from 'playwright-core';

import { collectGeometry } from '../lib/collect-geometry.mjs';
import { checkFrame, checkRuleEnds, checkScrollWidth, closeTo, formatFailure } from '../lib/geometry.mjs';
import { findBrowser } from './lib/browser.mjs';
import { ensureFixtureBuild } from '../lib/fixture-build.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtureConfig = join(root, 'scripts', 'site-test', 'fixtures', 'site', CONFIG_FILE_NAME);
const dist = join(await ensureFixtureBuild(), 'production');
const shots = join(root, '.cache', 'layout-screenshots');
const config = loadConfig({ configPath: fixtureConfig });
const site = /** @type {import('coffer').SiteConfig} */ (config.sites.find((candidate) => candidate.id === 'ba3a.dev'));
const projectsDir = /** @type {string} */ (site.projects?.dir);

/** The reading width of an answer in the FAQ of a landing page, in px. */
const ANSWER_CAP = 780;

/** @typedef {{ url: string, type: string }} ManifestPage */
/** @typedef {{ check: string, detail: string }} Problem */

/** @type {{ pages: ManifestPage[] }} */
const manifest = JSON.parse(readFileSync(join(dist, site.id, MANIFEST_FILE_NAME), 'utf8'));
/** @type {any[]} The project.yaml of each project of the fixture, with its slug. */
const projects = readdirSync(projectsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => ({ slug: entry.name, ...parseYaml(readFileSync(join(projectsDir, entry.name, 'project.yaml'), 'utf8')) }));

/** @param {string} url @returns {string} The HTML of a built page. */
function htmlOf(url) {
  return readFileSync(join(dist, site.id, ...url.split('/').filter(Boolean), 'index.html'), 'utf8');
}

const projectPages = manifest.pages.filter((entry) => entry.type === 'project');
const landingPages = projectPages.filter((entry) => htmlOf(entry.url).includes('<div class="landing '));
const gamePages = projectPages.filter((entry) => htmlOf(entry.url).includes('class="game-page"'));
const tocPosts = manifest.pages.filter((entry) => entry.type === 'post' && htmlOf(entry.url).includes('post-layout has-toc'));
const docsPages = manifest.pages.filter((entry) => entry.type === 'docs');

/** @type {Map<string, import('coffer').ServerHandle>} */
const servers = new Map();
/** @type {import('playwright-core').Browser | undefined} */
let browser;

before(async () => {
  const executablePath = findBrowser();
  for (const each of config.sites) servers.set(each.id, await startServer({ dir: join(dist, each.id), host: '127.0.0.1', port: 0 }));
  browser = await chromium.launch({ executablePath, headless: true });
  mkdirSync(shots, { recursive: true });
});

after(async () => {
  await browser?.close();
  await Promise.all([...servers.values()].map((handle) => handle.close()));
});

/**
 * Opens one page and runs a reader in it.
 *
 * @template T
 * @param {{ siteId?: string, url: string, width: number, read: (arg: any) => T, arg?: any }} options
 * @returns {Promise<T>}
 */
async function inPage({ siteId = site.id, url, width, read, arg }) {
  const base = /** @type {{ url: string }} */ (servers.get(siteId)).url;
  const context = await /** @type {import('playwright-core').Browser} */ (browser).newContext({ colorScheme: 'light', viewport: { width, height: 900 } });
  try {
    const page = await context.newPage();
    const response = await page.goto(new URL(url, base).href, { waitUntil: 'load' });
    assert.equal(response?.status(), 200, `${url} answers 200`);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    return await page.evaluate(read, arg);
  } finally {
    await context.close();
  }
}

/** @param {string} url @param {number} width @returns {Promise<ReturnType<typeof collectGeometry>>} */
function geometryOf(url, width) {
  return inPage({ url, width, read: collectGeometry, arg: { viewportWidth: width } });
}

/** @param {Problem[]} problems @param {string} url @param {number} width */
function assertNone(problems, url, width) {
  assert.equal(problems.length, 0, `\n${problems.map((problem) => formatFailure({ site: site.id, page: url, width, scheme: 'light', ...problem })).join('\n')}`);
}

/** Runs in the page: the boxes of a landing page. */
function measureLanding() {
  /** @param {Element} el */
  const content = (el) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return { left: box.left + Number.parseFloat(style.paddingLeft), right: box.right - Number.parseFloat(style.paddingRight) };
  };
  /** @param {Element} el */
  const edges = (el) => {
    const box = el.getBoundingClientRect();
    return { left: box.left, right: box.right };
  };
  const view = document.documentElement.clientWidth;
  const header = document.querySelector('body > header');
  const footer = document.querySelector('body > footer');
  const main = document.querySelector('main');
  const sections = [...document.querySelectorAll('.lp-section')].map((el) => ({
    id: el.id,
    ...edges(el),
    divider: Number.parseFloat(getComputedStyle(el).borderTopWidth) > 0,
    wrap: (() => {
      const wrap = el.querySelector(':scope > .lp-wrap');
      return wrap ? content(wrap) : null;
    })(),
  }));
  const faq = document.querySelector('.lp-s-faq');
  const answers = [...document.querySelectorAll('.lp-s-faq .lp-answer p')].map((el) => edges(el));
  const questions = [...document.querySelectorAll('.lp-s-faq details')].map((el) => edges(el));
  // The comparison table: the head cells and the first body row, column by column.
  const heads = [...document.querySelectorAll('.lp-s-compare thead tr:first-child > *')].map((el) => edges(el));
  const cells = [...document.querySelectorAll('.lp-s-compare tbody tr:first-child > *')].map((el) => edges(el));
  const tables = [...document.querySelectorAll('.lp-s-compare thead, .lp-s-compare tbody')].map((el) => edges(el));
  return {
    view,
    header: header ? content(header) : null,
    footer: footer ? content(footer) : null,
    main: main ? edges(main) : null,
    sections,
    hasFaq: Boolean(faq),
    answers,
    questions,
    heads,
    cells,
    tables,
    scrollWidth: document.documentElement.scrollWidth,
  };
}

/** Runs in the page: the table of contents of a post. */
function measureToc() {
  const toc = document.querySelector('.post-layout.has-toc .toc');
  const body = document.querySelector('.post-layout.has-toc .post-body');
  const main = document.querySelector('main');
  if (!toc || !body || !main) return null;
  const box = toc.getBoundingClientRect();
  const text = body.getBoundingClientRect();
  const column = main.getBoundingClientRect();
  return { float: getComputedStyle(toc).float, toc: { left: box.left, right: box.right, top: box.top, bottom: box.bottom }, body: { left: text.left, right: text.right, top: text.top }, column: { left: column.left, right: column.right } };
}

/** Runs in the page: the faces of the headings and buttons of a game page. */
function measureGame() {
  const items = [...document.querySelectorAll('.game-page h1, .game-page h2, .game-page h3, .game-page .project-pitch, .game-page .game-button')];
  return items.map((el) => {
    const style = getComputedStyle(el);
    return { label: `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''}`, synthesis: style.fontSynthesisWeight, family: style.fontFamily };
  });
}

describe('landing page', () => {
  assert.ok(landingPages.length > 0, 'the fixture has a landing page');
  for (const { url } of landingPages) {
    for (const width of [375, 1280]) {
      test(`${url} at ${width} px: the frame is the section column, the main and the dividers are full-bleed`, async () => {
        const measured = await inPage({ url, width, read: measureLanding });
        /** @type {Problem[]} */
        const problems = [];
        const wrap = measured.sections.find((section) => section.wrap)?.wrap;
        assert.ok(wrap, 'a section has a column');
        for (const [name, edges] of /** @type {const} */ ([['header', measured.header], ['footer', measured.footer]])) {
          if (!edges) problems.push({ check: 'frame-missing', detail: `no ${name}` });
          else if (!closeTo(edges.left, wrap.left) || !closeTo(edges.right, wrap.right)) problems.push({ check: `${name}-column`, detail: `${name} ${edges.left}-${edges.right}, the section column ${wrap.left}-${wrap.right}` });
        }
        const main = measured.main;
        if (!main || !closeTo(main.left, 0) || !closeTo(main.right, measured.view)) problems.push({ check: 'main-full-bleed', detail: `main ${main?.left}-${main?.right}, the page 0-${measured.view}` });
        const dividers = measured.sections.filter((section) => section.divider);
        if (dividers.length === 0) problems.push({ check: 'dividers', detail: 'no section has a divider' });
        for (const section of dividers) {
          if (!closeTo(section.left, 0) || !closeTo(section.right, measured.view)) problems.push({ check: 'divider-full-bleed', detail: `the divider of #${section.id} is ${section.left}-${section.right}, the page 0-${measured.view}` });
        }
        for (const section of measured.sections) {
          if (section.wrap && (!closeTo(section.wrap.left, wrap.left) || !closeTo(section.wrap.right, wrap.right))) problems.push({ check: 'section-column', detail: `#${section.id} column ${section.wrap.left}-${section.wrap.right}, the first ${wrap.left}-${wrap.right}` });
        }
        problems.push(...checkScrollWidth(measured.scrollWidth, width));
        assertNone(problems, url, width);
      });

      test(`${url} at ${width} px: the rules and the frame of the page pass the geometry checks`, async () => {
        const geometry = await geometryOf(url, width);
        assertNone([...checkFrame(geometry.frame), ...checkRuleEnds(geometry.rules, geometry.frame.header, width), ...checkScrollWidth(geometry.scrollWidth, width)], url, width);
      });
    }
  }

  const faqUrl = landingPages.find((entry) => htmlOf(entry.url).includes('id="faq"'))?.url;
  test('the FAQ has the width of the other sections, and only its answers are capped', async () => {
    assert.ok(faqUrl, 'a landing page of the fixture has a FAQ');
    const measured = await inPage({ url: faqUrl, width: 1280, read: measureLanding });
    const faq = /** @type {NonNullable<typeof measured.sections[number]['wrap']>} */ (measured.sections.find((section) => section.id === 'faq')?.wrap);
    const other = /** @type {NonNullable<typeof measured.sections[number]['wrap']>} */ (measured.sections.find((section) => section.id !== 'faq' && section.wrap)?.wrap);
    assert.ok(faq && other);
    assert.ok(closeTo(faq.right - faq.left, other.right - other.left), `the FAQ column is ${faq.right - faq.left}, another section has ${other.right - other.left}`);
    assert.ok(measured.questions.length > 0);
    for (const question of measured.questions) {
      assert.ok(closeTo(question.left, faq.left) && closeTo(question.right, faq.right), `a question row ${question.left}-${question.right} fills the column ${faq.left}-${faq.right}`);
    }
    assert.ok(measured.answers.length > 0);
    for (const answer of measured.answers) {
      assert.ok(answer.right - answer.left <= ANSWER_CAP + 1, `an answer is ${answer.right - answer.left} wide, the cap is ${ANSWER_CAP}`);
    }
    assert.ok(measured.answers.some((answer) => answer.right - answer.left < faq.right - faq.left - 1), 'the answers are narrower than the column');
  });

  test('the head and the body of the comparison table have the same columns', async () => {
    const url = landingPages.find((entry) => htmlOf(entry.url).includes('id="compare"'))?.url;
    assert.ok(url, 'a landing page of the fixture has a comparison');
    for (const width of [375, 1280]) {
      const measured = await inPage({ url, width, read: measureLanding });
      assert.ok(measured.heads.length >= 2 && measured.heads.length === measured.cells.length, 'the head and the body have the same number of columns');
      measured.heads.forEach((head, index) => {
        const cell = measured.cells[index];
        assert.ok(closeTo(head.left, cell.left) && closeTo(head.right, cell.right), `at ${width} px column ${index + 1}: head ${head.left}-${head.right}, body ${cell.left}-${cell.right}`);
      });
    }
  });
});

describe('post with a table of contents', () => {
  test('the contents float inside the narrow column at 1280 px and do not float at 375 px', async () => {
    assert.ok(tocPosts.length > 0, 'a post of the fixture has a table of contents');
    for (const { url } of tocPosts) {
      const wide = await inPage({ url, width: 1280, read: measureToc });
      assert.ok(wide, `${url} has the contents`);
      assert.equal(wide.float, 'right', 'the contents float right at 1280');
      assert.ok(wide.toc.left >= wide.column.left - 1 && wide.toc.right <= wide.column.right + 1, `the contents ${wide.toc.left}-${wide.toc.right} are inside the column ${wide.column.left}-${wide.column.right}`);
      assert.ok(wide.toc.left > wide.body.left, 'the contents are beside the text, not before it');
      assert.ok(wide.toc.top < wide.toc.bottom && wide.toc.top <= wide.body.top + 200, 'the contents are at the top of the post');
      assert.ok(wide.column.right - wide.column.left < 1280 - 200, 'the column is the narrow one');
      const narrow = await inPage({ url, width: 375, read: measureToc });
      assert.ok(narrow);
      assert.equal(narrow.float, 'none', 'the contents do not float at 375');
      assert.ok(narrow.toc.right <= 375 + 1, 'the contents fit the screen');
    }
  });
});

describe('documentation pages', () => {
  assert.ok(docsPages.length > 0, 'the fixture has documentation pages');
  for (const { url } of docsPages) {
    for (const width of [375, 1280]) {
      test(`${url} at ${width} px: the frame, the rules and the page width`, async () => {
        const geometry = await geometryOf(url, width);
        assertNone([...checkFrame(geometry.frame), ...checkRuleEnds(geometry.rules, geometry.frame.header, width), ...checkScrollWidth(geometry.scrollWidth, width)], url, width);
      });
    }
  }
});

describe('game page', () => {
  test('the headings and buttons use the display font and have no synthetic bold', async () => {
    assert.ok(gamePages.length > 0, 'the fixture has a game');
    for (const { url } of gamePages) {
      const slug = url.split('/').filter(Boolean).at(-1);
      const font = projects.find((project) => project.slug === slug)?.displayFont;
      assert.ok(font, `${slug} declares a display font`);
      const items = await inPage({ url, width: 1280, read: measureGame });
      assert.ok(items.some((item) => item.label.startsWith('h1')) && items.some((item) => item.label.includes('game-button')), 'the page has a heading and a button');
      for (const item of items) {
        assert.equal(item.synthesis, 'none', `${item.label} has font-synthesis-weight ${item.synthesis}`);
        assert.ok(item.family.split(',')[0].replaceAll('"', '').trim() === font, `${item.label} uses ${font}, not ${item.family}`);
      }
    }
  });
});

describe('screenshots', () => {
  test('one full-page screenshot of each type of page is saved for review', async () => {
    /** @type {{ name: string, siteId: string, url: string }[]} */
    const wanted = [];
    for (const each of config.sites) {
      const pages = /** @type {{ pages: ManifestPage[] }} */ (JSON.parse(readFileSync(join(dist, each.id, MANIFEST_FILE_NAME), 'utf8'))).pages;
      for (const type of new Set(pages.map((entry) => entry.type))) {
        const entry = /** @type {ManifestPage} */ (pages.find((candidate) => candidate.type === type));
        wanted.push({ name: `${each.id}-${type}`, siteId: each.id, url: entry.url });
      }
    }
    for (const [label, list] of /** @type {const} */ ([['landing', landingPages], ['game', gamePages], ['post-with-toc', tocPosts]])) {
      assert.ok(list.length > 0, `the fixture has a ${label} page`);
      wanted.push({ name: `${site.id}-${label}`, siteId: site.id, url: list[0].url });
    }
    for (const { name, siteId, url } of wanted) {
      const context = await /** @type {import('playwright-core').Browser} */ (browser).newContext({ colorScheme: 'light', viewport: { width: 1280, height: 900 } });
      try {
        const page = await context.newPage();
        await page.goto(new URL(url, /** @type {{ url: string }} */ (servers.get(siteId)).url).href, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
      } finally {
        await context.close();
      }
      assert.ok(existsSync(join(shots, `${name}.png`)), `${name}.png is saved`);
    }
  });
});
