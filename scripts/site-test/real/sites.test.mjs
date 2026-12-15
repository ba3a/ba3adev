// Invariants of the build of the real sites. `npm run check:real` builds them into
// `.cache/test-dist` and checks them first. Every expected value comes from the configuration, so
// no change of content needs a change here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG_FILE_NAME, MANIFEST_FILE_NAME, REPORT_DIR_NAME, REPORT_FILE_NAME, loadConfig } from 'coffer';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const dist = join(root, '.cache', 'test-dist');
const config = loadConfig({ configPath: join(root, CONFIG_FILE_NAME) });

/** @param {string} path @returns {string} */
function read(path) {
  assert.ok(existsSync(path), `${path} exists (run "npm run check:real")`);
  return readFileSync(path, 'utf8');
}

/**
 * @param {string} siteId
 * @returns {{ pages: { url: string, file: string }[], posts: { source: string }[] }}
 */
const manifestOf = (siteId) => JSON.parse(read(join(dist, siteId, MANIFEST_FILE_NAME)));

for (const site of config.sites) {
  test(`${site.id}: the site is built, and every page has the configured language on <html>`, () => {
    const { pages } = manifestOf(site.id);
    const files = new Set(pages.map((page) => page.file));
    for (const file of ['index.html', '404.html']) assert.ok(files.has(file), `${file} is a page of the build`);
    for (const file of files) {
      const lang = /<html\b[^>]*\slang="([^"]*)"/.exec(read(join(dist, site.id, ...file.split('/'))))?.[1];
      assert.equal(lang, site.lang, `${site.id}/${file}`);
    }
  });
}

test('the sites do not share output', () => {
  assert.equal(new Set(config.sites.map((site) => site.id)).size, config.sites.length, 'every site has its own output folder');
  /** @type {Map<string, string>} The site that published each post source. */
  const publishedBy = new Map();
  for (const site of config.sites) {
    const { pages, posts } = manifestOf(site.id);
    for (const { source } of posts) {
      assert.equal(publishedBy.get(source), undefined, `${source} is published by ${site.id} only`);
      publishedBy.set(source, site.id);
    }
    // Every address a page gives as its own is on its site.
    for (const { file } of pages) {
      const canonical = /<link rel="canonical" href="([^"]*)">/.exec(read(join(dist, site.id, ...file.split('/'))))?.[1];
      if (file === 'index.html') assert.equal(canonical, `${site.baseUrl}/`, `${site.id}/${file}`);
      else if (canonical !== undefined) assert.ok(canonical.startsWith(`${site.baseUrl}/`), `${site.id}/${file} has the address ${canonical}`);
    }
  }
});

test('the build report covers every site and has no error', () => {
  const report = JSON.parse(read(join(root, REPORT_DIR_NAME, REPORT_FILE_NAME)));
  assert.deepEqual(report.errors, []);
  for (const site of config.sites) assert.ok(report.info.some((entry) => entry.site === site.id), `the report is of a build of ${site.id}`);
});

// The site links (`links` in coffer.yaml) are for the home page only: the CV lists the profiles of cv.yaml.
for (const site of config.sites.filter((s) => s.links?.length)) {
  test(`${site.id}: the site links are on the home page and not on the CV`, () => {
    const home = read(join(dist, site.id, 'index.html'));
    const cvPage = join(dist, site.id, 'cv', 'index.html');
    const cv = existsSync(cvPage) ? read(cvPage) : '';
    for (const { url } of site.links) {
      assert.ok(home.includes(`href="${url}"`), `${site.id}/index.html links to ${url}`);
      assert.ok(!cv.includes(url), `${site.id}/cv/index.html does not mention ${url}`);
    }
  });
}

test('the home page and the 404 page of every site show the social picture in link previews', () => {
  for (const site of config.sites) {
    assert.equal(site.defaultImage, '/assets/brand/social.png', `${site.id} sets defaultImage`);
    const picture = `${site.baseUrl}${site.defaultImage}`;
    assert.ok(existsSync(join(dist, site.id, 'assets', 'brand', 'social.png')), `${site.id}: the picture is in the output`);
    for (const file of ['index.html', '404.html']) {
      const html = read(join(dist, site.id, file));
      assert.ok(html.includes(`<meta property="og:image" content="${picture}">`), `${site.id}/${file}: og:image`);
      assert.ok(html.includes(`<meta name="twitter:image" content="${picture}">`), `${site.id}/${file}: twitter:image`);
    }
  }
});
