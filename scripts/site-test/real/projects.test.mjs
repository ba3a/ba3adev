// Invariants of the projects of the real sites. `npm run check:real` builds the sites into
// `.cache/test-dist` and checks them first. The projects come from the project folders of the
// content, so no new, removed or rewritten project needs a change here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG_FILE_NAME, loadConfig, loadProjects, projectUrl } from 'coffer';

import { hasSectionMarker, landingStyle, sourceHasSectionMarker } from '../lib/landing-markup.mjs';
import { accentOfStyle, contrastFailures, paletteSchemes, readFrontMatter } from '../lib/landing-palette.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const dist = join(root, '.cache', 'test-dist');
const config = loadConfig({ configPath: join(root, CONFIG_FILE_NAME) });
/** Where the build clones a git docs source, one folder per project. */
const checkouts = join(root, '.cache', 'repos');

/**
 * @param {string} siteId
 * @param {string} url Site-relative address; one that ends in "/" is the page there.
 * @returns {string} The file of the build that answers it.
 */
function fileOf(siteId, url) {
  const path = decodeURIComponent(url).split('/').filter(Boolean);
  if (url.endsWith('/')) path.push('index.html');
  const file = join(dist, siteId, ...path);
  assert.ok(existsSync(file), `${siteId}${url} is in the build (run "npm run check:real")`);
  return file;
}

/** @param {string} siteId @param {string} url @returns {string} */
const read = (siteId, url) => readFileSync(fileOf(siteId, url), 'utf8');

/**
 * @param {import('coffer').SiteConfig} site
 * @param {Record<string, any> | undefined} accent
 * @param {string} source Where the accent is declared, for the message.
 */
function assertContrast(site, accent, source) {
  assert.ok(site.theme, `${site.id} has a theme with a landing layout`);
  const css = readFileSync(join(site.theme, 'assets', 'landing.css'), 'utf8');
  for (const [scheme, tokens] of Object.entries(paletteSchemes(css, accent))) {
    assert.deepEqual(contrastFailures(tokens), [], `${source}, ${scheme}`);
  }
}

for (const site of config.sites) {
  if (!site.projects) continue;
  // In the order of the projects page: by `order`, then by name.
  const projects = loadProjects(site.projects.dir);
  const indexUrl = `/${site.urls.projects}/`;

  test(`${site.id}: ${indexUrl} lists every project, in order, each with its card`, () => {
    const cards = [...read(site.id, indexUrl).matchAll(/<article class="project-card">[\s\S]*?<\/article>/g)].map(([card]) => card);
    assert.deepEqual(
      cards.map((card) => /<h[1-6] class="project-card-title"><a href="([^"]*)"/.exec(card)?.[1]),
      projects.map((project) => projectUrl(site.urls.projects, project.slug)),
    );
    for (const card of cards) {
      const picture = /<img src="([^"]*)"/.exec(card)?.[1];
      assert.ok(picture, `the card has a picture: ${card}`);
      fileOf(site.id, picture);
    }
  });

  for (const project of projects) {
    const url = projectUrl(site.urls.projects, project.slug);
    const docs = /** @type {{ source: { git: string } | { dir: string }, guides: unknown[], reference: object | null } | null | undefined} */ (project.fields.docs);

    test(`${site.id}${url}: the project has a page without a leftover section marker, and a feed`, () => {
      assert.equal(hasSectionMarker(read(site.id, url)), false, `${site.id}${url} has a leftover section marker`);
      const feed = read(site.id, `${url}feed.xml`);
      assert.match(feed, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/);
      assert.ok(feed.includes(`href="${site.baseUrl}${url}feed.xml"`), 'the feed names its own address');
    });

    if (project.landing && docs) {
      const { file } = project.landing;
      test(`${site.id}${url}: the accent of the landing page has AA contrast in both schemes`, () => {
        const checkout = 'dir' in docs.source ? docs.source.dir : join(checkouts, project.slug);
        const source = join(checkout, ...file.split('/'));
        assert.ok(existsSync(source), `${source} was fetched (run "npm run check:real")`);
        assertContrast(site, readFrontMatter(source).accent, source);
        // The colours the built page declares, when its text is laid out as a landing page.
        const style = landingStyle(read(site.id, url));
        if (sourceHasSectionMarker(readFileSync(source, 'utf8'))) assert.notEqual(style, undefined, `${site.id}${url} has the landing wrapper`);
        if (style !== undefined) assertContrast(site, accentOfStyle(style), `the page ${site.id}${url}`);
      });
    }

    // The engine publishes a docs index only for a docs source with guides or a reference.
    if (docs && (docs.guides.length > 0 || docs.reference)) {
      test(`${site.id}${url}: the docs source has an index page`, () => {
        assert.match(read(site.id, `${url}${site.urls.docs}/`), /<h1[\s>]/);
      });
    }
  }
}
