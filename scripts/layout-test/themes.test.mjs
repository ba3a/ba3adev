// Layout of the two themes in a browser: the frame of the page, the lists of posts, whole posts on
// the list pages, wide content, the footer, the links under the home sections and the header
// mark. It serves the production build of the fixture site (fixtures/site/, built into
// .cache/test-fixture-dist by `npm run test:sites`) and measures boxes and computed styles at
// 375 and 1280 px in the light and the dark colour scheme. It compares no pixels.
//
// Every page address comes from the manifest of the build and every expected value from the
// fixture sources and configuration. The comparisons are in scripts/lib/geometry.mjs.
//
// It needs a Chromium-based browser: set CHROME_PATH or install Chrome, Edge or Chromium in the
// usual place. Without one the tests fail; they never skip.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG_FILE_NAME, MANIFEST_FILE_NAME, loadConfig, startServer } from 'coffer';
import { chromium } from 'playwright-core';

import { collectGeometry } from '../lib/collect-geometry.mjs';
import {
  TYPOGRAPHY_PROPERTIES,
  EDGE_TOLERANCE,
  checkEqualEdges,
  checkFrame,
  checkPostSeparators,
  checkRuleEnds,
  checkRuleGaps,
  checkSameTypography,
  checkScrollWidth,
  checkStatus,
  checkWithinColumn,
  closeTo,
  formatFailure,
} from '../lib/geometry.mjs';
import { listPages } from '../site-test/lib/full-posts.mjs';
import { findBrowser } from './lib/browser.mjs';
import { measurePage, measureSchemes } from './lib/measure.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtureConfig = join(root, 'scripts', 'site-test', 'fixtures', 'site', CONFIG_FILE_NAME);
const dist = join(root, '.cache', 'test-fixture-dist', 'production');
const config = loadConfig({ configPath: fixtureConfig });

const WIDTHS = [375, 1280];
const SCHEMES = /** @type {const} */ (['light', 'dark']);

/** The properties of a demoted heading that must match the heading of the post page. */
const HEADING_FACE = /** @type {readonly string[]} */ (['fontFamily', 'fontWeight', 'fontStyle', 'textTransform']);

/** Where the footer text sits, by theme: the design of each theme. */
const FOOTER_ALIGN = /** @type {Record<string, 'left' | 'center'>} */ ({ ba3a: 'left', my: 'center' });

/**
 * @typedef {{ url: string, file: string, type: string }} ManifestPage
 * @typedef {{ pages: ManifestPage[], posts: { url: string, blog: string }[], tags: { url: string, posts: string[] }[], series: { url: string, posts: string[] }[] }} Manifest
 * @typedef {{ check: string, detail: string }} Problem
 */

/** @param {string} siteId @returns {Manifest} */
function manifestOf(siteId) {
  const path = join(dist, siteId, MANIFEST_FILE_NAME);
  assert.ok(existsSync(path), `${path} exists (run "npm run test:sites")`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** @type {Map<string, import('coffer').ServerHandle | { close: () => Promise<void>, url: string }>} */
const servers = new Map();
/** @type {import('playwright-core').Browser | undefined} */
let browser;

before(async () => {
  const executablePath = findBrowser();
  for (const site of config.sites) {
    servers.set(site.id, await startServer({ dir: join(dist, site.id), host: '127.0.0.1', port: 0 }));
  }
  browser = await chromium.launch({ executablePath, headless: true });
});

after(async () => {
  await browser?.close();
  await Promise.all([...servers.values()].map((server) => server.close()));
});

/**
 * Opens every page of a site in one browser context and measures it.
 *
 * @param {import('coffer').SiteConfig} site
 * @param {number} width
 * @param {'light' | 'dark'} scheme
 */
async function measureSite(site, width, scheme) {
  const manifest = manifestOf(site.id);
  const base = /** @type {{ url: string }} */ (servers.get(site.id)).url;
  const context = await /** @type {import('playwright-core').Browser} */ (browser).newContext({ colorScheme: scheme, viewport: { width, height: 900 } });
  try {
    const page = await context.newPage();
    /** @type {{ page: ManifestPage, geometry: ReturnType<typeof collectGeometry>, measured: ReturnType<typeof measurePage>, status: Problem[] }[]} */
    const results = [];
    for (const entry of manifest.pages.filter((candidate) => candidate.type !== 'not-found')) {
      const response = await page.goto(new URL(entry.url, base).href, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready.then(() => true));
      results.push({
        page: entry,
        status: checkStatus(response?.status(), entry.url),
        geometry: await page.evaluate(collectGeometry, { viewportWidth: width }),
        measured: await page.evaluate(measurePage, { typography: [...TYPOGRAPHY_PROPERTIES] }),
      });
    }
    const home = /** @type {ManifestPage} */ (manifest.pages.find((entry) => entry.url === '/'));
    await page.goto(new URL(home.url, base).href, { waitUntil: 'load' });
    const schemes = await page.evaluate(measureSchemes);
    return { manifest, results, schemes };
  } finally {
    await context.close();
  }
}

/**
 * Wide content stays in its box: a table is at most as wide as the page and, when it is wider than
 * the column, at most two thirds of the screen; every other box ends inside the column. Content
 * wider than its box scrolls inside the box.
 *
 * @param {ReturnType<typeof measurePage>['bodies'][number]} body
 * @param {number} width Viewport width.
 * @returns {Problem[]}
 */
function checkWide(body, width) {
  /** @type {Problem[]} */
  const problems = [];
  const columnWidth = body.column.right - body.column.left;
  for (const item of body.wide) {
    const label = `${body.label}: ${item.label}`;
    const boxWidth = item.box.right - item.box.left;
    if (item.isTable) {
      if (item.box.left < -EDGE_TOLERANCE || item.box.right > width + EDGE_TOLERANCE) {
        problems.push({ check: 'table-in-page', detail: `${label} ${item.box.left}-${item.box.right} leaves the page 0-${width}` });
      }
      if (boxWidth > columnWidth + EDGE_TOLERANCE && boxWidth > width * 0.67 + EDGE_TOLERANCE) {
        problems.push({ check: 'table-width', detail: `${label} is ${boxWidth} wide, the column ${columnWidth} and two thirds of the screen ${width * 0.67}` });
      }
    } else {
      problems.push(...checkWithinColumn({ label, box: item.box, column: body.column, scrollWidth: item.scrollWidth, clientWidth: item.clientWidth, overflowX: item.overflowX }));
      continue;
    }
    // A table whose content is wider than the column, on a screen where two thirds of the width is more than the
    // column, grows past the column and is centred on it.
    if (item.isTable && item.scrollWidth > columnWidth + EDGE_TOLERANCE && width * 0.67 > columnWidth + EDGE_TOLERANCE) {
      if (!(boxWidth > columnWidth + EDGE_TOLERANCE)) {
        problems.push({ check: 'table-grows', detail: `${label} is ${boxWidth} wide, its content ${item.scrollWidth} is wider than the column ${columnWidth}, so it may grow beyond it` });
      }
      const offset = (item.box.left + item.box.right) / 2 - (body.column.left + body.column.right) / 2;
      if (Math.abs(offset) > EDGE_TOLERANCE) {
        problems.push({ check: 'table-centred', detail: `${label} is centred ${offset} from the centre of the column` });
      }
    }
    if (item.scrollWidth > item.clientWidth + EDGE_TOLERANCE && item.overflowX !== 'auto' && item.overflowX !== 'scroll') {
      problems.push({ check: 'inner-scroll', detail: `${label} content ${item.scrollWidth} is wider than the box ${item.clientWidth} and overflow-x is ${item.overflowX}` });
    }
  }
  return problems;
}

/**
 * Every problem of one site at one width in one scheme, as lines of text.
 *
 * @param {import('coffer').SiteConfig} site
 * @param {number} width
 * @param {'light' | 'dark'} scheme
 */
async function problemsOf(site, width, scheme) {
  const { manifest, results, schemes } = await measureSite(site, width, scheme);
  const theme = basename(site.theme);
  /** @type {string[]} */
  const lines = [];
  /** @param {string} pageName @param {Problem[]} problems */
  const report = (pageName, problems) => {
    for (const problem of problems) lines.push(formatFailure({ site: site.id, page: pageName, width, scheme, ...problem }));
  };

  /** @type {Map<string, Record<string, Record<string, string>>>} */
  const postTypography = new Map();
  for (const { page, measured } of results) {
    if (page.type === 'post' && measured.bodies[0]) postTypography.set(page.url, measured.bodies[0].typography);
  }

  /** @type {{ url: string, width: number, wide: boolean }[]} */
  const columns = [];
  /** @type {{ url: string, label: string, kind: string, fontSize: number, gapAbove: number | null, color: string }[]} */
  const sectionLinks = [];

  for (const { page, geometry, measured, status } of results) {
    const name = page.url;
    report(name, status);
    const frame = geometry.frame;
    const edges = frame.header ?? frame.main ?? frame.footer;
    report(name, [...checkFrame(frame), ...checkRuleEnds(geometry.rules, edges, width), ...checkScrollWidth(geometry.scrollWidth, width)]);

    // No side padding on the three frame elements (the main element of a landing page is full-bleed and has its own).
    for (const element of /** @type {const} */ (['header', 'main', 'footer'])) {
      const padding = measured.sidePadding[element];
      if (!padding || (element === 'main' && measured.landing)) continue;
      if (padding.left !== 0 || padding.right !== 0) report(name, [{ check: 'frame-padding', detail: `${element} has side padding ${padding.left}/${padding.right}` }]);
    }

    if (!measured.landing && measured.mainWidth !== null) columns.push({ url: name, width: measured.mainWidth, wide: measured.wideColumn });

    // Footer text alignment.
    const alignment = FOOTER_ALIGN[theme];
    assert.ok(alignment, `the layout test knows the footer alignment of the theme "${theme}"`);
    const footer = frame.footer;
    for (const text of measured.footerTexts) {
      if (!footer) break;
      if (alignment === 'left') {
        report(name, checkEqualEdges(`footer text (${text.label})`, text.text, 'footer', footer, ['left']));
      } else {
        const textCentre = (text.text.left + text.text.right) / 2;
        const footerCentre = (footer.left + footer.right) / 2;
        if (!closeTo(textCentre, footerCentre)) report(name, [{ check: 'footer-align', detail: `footer text (${text.label}) is centred at ${textCentre}, the footer at ${footerCentre}` }]);
      }
    }

    // Lists of posts.
    for (const list of measured.lists) {
      report(name, checkPostSeparators(list.items));
      const gaps = list.items.flatMap((item) => (item.below === null ? [] : [{ label: item.label, above: item.above, below: item.below }]));
      report(name, checkRuleGaps(gaps));
      for (const item of list.items) {
        if (item.full) {
          if (!closeTo(item.paddingTop, item.paddingBottom) || item.paddingTop <= measured.root) {
            report(name, [{ check: 'full-post-spacing', detail: `${item.label} padding ${item.paddingTop}/${item.paddingBottom}, expected equal and more than ${measured.root}` }]);
          }
        }
      }
      if (list.tailGap !== null && gaps.length > 0) {
        const first = list.items[0];
        const between = first.above + Number.parseFloat(first.borderBottom.width) + /** @type {number} */ (first.below);
        if (!closeTo(list.tailGap, between)) report(name, [{ check: 'list-tail', detail: `the link under the list is ${list.tailGap} from the last item's text, the items are ${between} apart` }]);
      }
    }

    // Which list pages show whole posts, and that they list the posts of the manifest.
    const listed = measured.lists.flatMap((list) => list.items);
    if (['blog-index', 'tag', 'series'].includes(page.type)) {
      const expected = (listPages(manifest, site.blogs).find((entry) => entry.url === page.url)?.posts ?? []).map((post) => post.url);
      assert.deepEqual(listed.map((item) => item.href).sort(), [...expected].sort(), `${name} lists its posts`);
      for (const item of listed) {
        if (!item.full) report(name, [{ check: 'full-post', detail: `${item.label} shows no post body, the blog shows whole posts` }]);
      }
    } else if (page.type === 'home') {
      for (const item of listed) {
        if (item.full) report(name, [{ check: 'compact-list', detail: `${item.label} on the home page shows a whole post` }]);
      }
    }

    // Full posts and the post page share their typography; wide content stays in its box.
    for (const body of measured.bodies) {
      report(name, checkWide(body, width));
    }
    for (const item of listed) {
      if (!item.full || !item.href) continue;
      const reference = postTypography.get(item.href);
      const body = measured.bodies.find((candidate) => candidate.label === `post body in ${item.href}`);
      if (!reference || !body) continue;
      for (const [tag, style] of Object.entries(body.typography)) {
        // The engine demotes the headings of a post in a list by one level and keeps each level's size.
        const pageTag = /^h[2-6]$/.test(tag) ? `h${Number(tag[1]) - 1}` : tag;
        if (!reference[pageTag]) continue;
        // The engine sizes a demoted heading by its own rules (a fixed size, no theme letter spacing), so only its face is compared.
        const properties = pageTag === tag ? TYPOGRAPHY_PROPERTIES : HEADING_FACE;
        report(name, checkSameTypography(`${item.href} in the list (${tag})`, style, `the post page (${pageTag})`, reference[pageTag], properties));
      }
    }

    for (const link of measured.sectionLinks) sectionLinks.push({ url: name, ...link });
  }

  // One narrow column for text pages, a wide one for the docs and the project cards.
  const narrow = columns.filter((column) => !column.wide);
  const wide = columns.filter((column) => column.wide);
  assert.ok(narrow.length > 0, `${site.id} has pages with the narrow column`);
  for (const column of narrow) {
    if (!closeTo(column.width, narrow[0].width)) lines.push(formatFailure({ site: site.id, page: column.url, width, scheme, check: 'column-width', detail: `narrow column ${column.width}, ${narrow[0].url} has ${narrow[0].width}` }));
  }
  // On a phone the column is narrower than its measure, so the page keeps a gutter of 1rem on each side.
  for (const column of narrow) {
    if (width <= 480 && !closeTo(column.width, width - 32)) lines.push(formatFailure({ site: site.id, page: column.url, width, scheme, check: 'gutter', detail: `the column is ${column.width} wide on a ${width} px screen, expected ${width - 32} (a 1rem gutter on each side)` }));
  }
  for (const column of wide) {
    const roomy = width - 32 > narrow[0].width + 1;
    if (roomy && column.width <= narrow[0].width + 1) lines.push(formatFailure({ site: site.id, page: column.url, width, scheme, check: 'column-width', detail: `wide column ${column.width} is not wider than the narrow one ${narrow[0].width}` }));
    if (!roomy && !closeTo(column.width, narrow[0].width)) lines.push(formatFailure({ site: site.id, page: column.url, width, scheme, check: 'column-width', detail: `wide column ${column.width} differs from the page width column ${narrow[0].width}` }));
  }
  if (theme === 'my') assert.equal(wide.length, 0, 'the my theme has one column');
  else assert.ok(wide.length > 0, `${site.id} has pages with the wide column (docs, project cards)`);

  // The links under the home sections.
  const section = sectionLinks.filter((link) => link.kind === 'section');
  const secondary = sectionLinks.filter((link) => link.kind === 'secondary');
  if (theme === 'ba3a') {
    assert.ok(section.some((link) => link.label.includes('all-projects')), `${site.id} has an "All projects" link`);
    assert.ok(section.some((link) => link.label.includes('all-posts')), `${site.id} has an "All posts" link`);
    assert.ok(secondary.length > 0, `${site.id} has secondary links`);
  }
  for (const link of section) {
    if (!closeTo(link.fontSize, section[0].fontSize)) lines.push(formatFailure({ site: site.id, page: link.url, width, scheme, check: 'section-link', detail: `${link.label} has font size ${link.fontSize}, ${section[0].label} has ${section[0].fontSize}` }));
    if (link.gapAbove === null || section[0].gapAbove === null || !closeTo(link.gapAbove, section[0].gapAbove)) lines.push(formatFailure({ site: site.id, page: link.url, width, scheme, check: 'section-link', detail: `${link.label} is ${link.gapAbove} below the list, ${section[0].label} is ${section[0].gapAbove}` }));
  }
  const mutedColor = results[0].measured.mutedColor;
  for (const link of secondary) {
    if (link.color !== mutedColor) lines.push(formatFailure({ site: site.id, page: link.url, width, scheme, check: 'secondary-link', detail: `${link.label} colour ${link.color} is not the muted colour ${mutedColor}` }));
    if (section.length > 0 && !(link.fontSize < section[0].fontSize)) lines.push(formatFailure({ site: site.id, page: link.url, width, scheme, check: 'secondary-link', detail: `${link.label} font size ${link.fontSize} is not smaller than ${section[0].fontSize}` }));
    if (!(link.gapAbove !== null && (section.length === 0 || section[0].gapAbove === null || link.gapAbove >= section[0].gapAbove + 1))) lines.push(formatFailure({ site: site.id, page: link.url, width, scheme, check: 'secondary-link', detail: `${link.label} has no larger gap above than the section links` }));
  }

  // The header mark and the page colours follow the system scheme and data-theme.
  const markFor = (/** @type {string} */ state) => (/logo-dark\.svg/.test(schemes[state].mark) ? 'dark' : /\/logo\.svg/.test(schemes[state].mark) ? 'light' : 'none');
  for (const state of /** @type {const} */ (['light', 'dark'])) {
    if (markFor(state) !== state) lines.push(formatFailure({ site: site.id, page: '/', width, scheme, check: 'mark', detail: `data-theme=${state} gives the ${markFor(state)} mark (${schemes[state].mark})` }));
  }
  if (markFor('system') !== scheme) lines.push(formatFailure({ site: site.id, page: '/', width, scheme, check: 'mark', detail: `the ${scheme} system scheme gives the ${markFor('system')} mark (${schemes.system.mark})` }));
  if (schemes.light.background === schemes.dark.background || schemes.light.color === schemes.dark.color) {
    lines.push(formatFailure({ site: site.id, page: '/', width, scheme, check: 'colours', detail: 'the light and dark schemes have the same page colours' }));
  }
  for (const key of /** @type {const} */ (['background', 'color'])) {
    if (schemes.system[key] !== schemes[scheme][key]) lines.push(formatFailure({ site: site.id, page: '/', width, scheme, check: 'colours', detail: `the system ${scheme} ${key} ${schemes.system[key]} differs from data-theme=${scheme} ${schemes[scheme][key]}` }));
  }
  return lines;
}

describe('theme layout on the fixture site', () => {
  for (const site of config.sites) {
    for (const width of WIDTHS) {
      for (const scheme of SCHEMES) {
        test(`${site.id} at ${width} px, ${scheme} scheme`, async () => {
          const lines = await problemsOf(site, width, scheme);
          assert.equal(lines.length, 0, `\n${lines.join('\n')}`);
        });
      }
    }
  }
});

describe('print layout', () => {
  for (const site of config.sites) {
    test(`${site.id}: print drops the page frame: header, main and footer take the whole page width`, async () => {
      const base = /** @type {{ url: string }} */ (servers.get(site.id)).url;
      const context = await /** @type {import('playwright-core').Browser} */ (browser).newContext({ viewport: { width: 1280, height: 900 } });
      try {
        const page = await context.newPage();
        await page.goto(new URL('/', base).href, { waitUntil: 'load' });
        const screenMain = await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('main')).getBoundingClientRect().width);
        await page.emulateMedia({ media: 'print' });
        const widths = await page.evaluate(() => ({
          page: document.documentElement.clientWidth,
          header: /** @type {HTMLElement} */ (document.querySelector('.site-header')).getBoundingClientRect().width,
          main: /** @type {HTMLElement} */ (document.querySelector('main')).getBoundingClientRect().width,
          footer: /** @type {HTMLElement} */ (document.querySelector('.site-footer')).getBoundingClientRect().width,
        }));
        assert.ok(screenMain < widths.page - 100, `on screen the frame is narrower than the page (${screenMain} of ${widths.page})`);
        for (const name of /** @type {const} */ (['header', 'main', 'footer'])) {
          assert.ok(closeTo(widths[name], widths.page), `print: the ${name} is ${widths[name]} wide, the page ${widths.page}`);
        }
      } finally {
        await context.close();
      }
    });
  }
});

describe('header of the my theme', () => {
  for (const width of WIDTHS) {
    test(`the title, the tagline and the navigation are centred, one above the other, at ${width} px`, async () => {
      const site = /** @type {import('coffer').SiteConfig} */ (config.sites.find((candidate) => basename(candidate.theme) === 'my'));
      const base = /** @type {{ url: string }} */ (servers.get(site.id)).url;
      const context = await /** @type {import('playwright-core').Browser} */ (browser).newContext({ viewport: { width, height: 900 } });
      try {
        const page = await context.newPage();
        await page.goto(new URL('/', base).href, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready.then(() => true));
        const boxes = await page.evaluate(() => {
          /** @param {string} selector */
          const box = (selector) => {
            const element = document.querySelector(selector);
            if (!element) return null;
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, align: getComputedStyle(element).textAlign };
          };
          return {
            header: box('.site-header'),
            title: box('.site-header .site-title'),
            tagline: box('.site-header .site-tagline'),
            nav: box('.site-header nav ul'),
            toggle: box('.site-header .theme-switch'),
          };
        });
        const header = /** @type {NonNullable<typeof boxes.header>} */ (boxes.header);
        const centre = (header.left + header.right) / 2;
        for (const name of /** @type {const} */ (['title', 'tagline'])) {
          const box = boxes[name];
          assert.ok(box, `the header has the ${name}`);
          assert.ok(closeTo((box.left + box.right) / 2, centre), `the ${name} is centred in the header (${(box.left + box.right) / 2} of ${centre})`);
        }
        const title = /** @type {NonNullable<typeof boxes.title>} */ (boxes.title);
        const tagline = /** @type {NonNullable<typeof boxes.tagline>} */ (boxes.tagline);
        const nav = /** @type {NonNullable<typeof boxes.nav>} */ (boxes.nav);
        const toggle = /** @type {NonNullable<typeof boxes.toggle>} */ (boxes.toggle);
        // The navigation and the theme switch are one centred row (or two centred rows on a narrow screen).
        const sameRow = Math.abs(toggle.top - nav.top) < nav.bottom - nav.top;
        const rowCentre = sameRow ? (Math.min(nav.left, toggle.left) + Math.max(nav.right, toggle.right)) / 2 : (nav.left + nav.right) / 2;
        assert.ok(closeTo(rowCentre, centre), `the navigation row is centred in the header (${rowCentre} of ${centre})`);
        assert.ok(tagline.top >= title.bottom - 1, `the tagline (top ${tagline.top}) is below the title (bottom ${title.bottom})`);
        assert.ok(nav.top >= tagline.bottom - 1, `the navigation (top ${nav.top}) is below the tagline (bottom ${tagline.bottom})`);
        assert.equal(boxes.header?.align, 'center', 'the header text is centred');
      } finally {
        await context.close();
      }
    });
  }
});
