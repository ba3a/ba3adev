// Rules about the output of the two sites, checked on the fixture site. `npm run test:sites`
// builds the fixture (scripts/site-test/fixtures/site) into `.cache/test-fixture-dist` and runs
// `coffer check` on it before it starts these tests. They read the fixture `coffer.yaml`, the
// fixture sources and the production output. Every expected value comes from them, so a new
// fixture post needs no change here. They read nothing below `content/` of the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfig } from 'coffer';
import sharp from 'sharp';

import { assertFullPosts, listPages, mainOf, readManifest, readPage, readPostSource } from './lib/full-posts.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtureDir = join(root, 'scripts', 'site-test', 'fixtures', 'site');
const dist = join(root, '.cache', 'test-fixture-dist', 'production');
const config = loadConfig({ configPath: join(fixtureDir, 'coffer.yaml') });

/**
 * @param {string} site
 * @param {string} file Path inside the site's output, with forward slashes.
 * @returns {string}
 */
function output(site, file) {
  const path = join(dist, site, ...file.split('/'));
  assert.ok(
    existsSync(path),
    `${site}/${file} exists in .cache/test-fixture-dist/production (run "npm run test:sites", which builds the fixture first)`,
  );
  return readFileSync(path, 'utf8');
}

/**
 * Typography changes quotes, dashes and spaces, so source text and page text are folded first.
 *
 * @param {string} text
 * @returns {string}
 */
const fold = (text) =>
  text
    .replace(/[  ]/g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    // A sentence of home.md may wrap, and the page keeps the line break.
    .replace(/\s+/g, ' ');

/**
 * @param {import('coffer').SiteConfig} site
 * @returns {string} The first sentence of the first paragraph of home.md.
 */
function homeSentence(site) {
  const source = readFileSync(join(site.contentDir, 'home.md'), 'utf8').replace(/^---[^]*?\r?\n---\r?\n/, '');
  const paragraph = source
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .find((part) => part && !part.startsWith('#'));
  assert.ok(paragraph, `${site.id}: home.md has a paragraph`);
  return paragraph.split(/(?<=\.)\s/)[0].replace(/\s+/g, ' ');
}

/**
 * @param {import('coffer').SiteConfig} site
 * @returns {string} The URL path of the index of the first blog, with slashes on both ends.
 */
const blogUrl = (site) => (site.blogs[0].prefix === '' ? '/' : `/${site.blogs[0].prefix}/`);

/**
 * @param {string} dir Absolute directory.
 * @returns {string[]} Paths of every feed.xml below it, relative to it, with forward slashes.
 */
function feedFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === 'feed.xml')
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

/**
 * @param {string} dir Absolute directory.
 * @returns {string[]} Every Markdown file below it, absolute.
 */
function markdownFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => join(entry.parentPath, entry.name));
}

/** @param {{ source: string }} post @returns {string} */
const sourceOf = (post) => readFileSync(join(fixtureDir, post.source), 'utf8');

test('every theme folder exists and is documented, so the build can fall back to the default theme', () => {
  for (const site of config.sites) {
    assert.ok(existsSync(join(site.theme, 'README.md')), `${site.id}: the theme has a README.md`);
  }
});

test('the home page shows the text of home.md and the configured links, with no author note', () => {
  const sites = config.sites.filter((site) => site.links.length > 0 && existsSync(join(site.contentDir, 'home.md')));
  assert.ok(sites.length > 0, 'a site has a home.md and links');
  for (const site of sites) {
    const html = output(site.id, 'index.html');
    assert.ok(fold(html).includes(fold(homeSentence(site))), `${site.id}: the page has the text of home.md`);
    assert.doesNotMatch(html, /<!--\s*TODO/, `${site.id}: no author note`);
    for (const link of site.links) assert.ok(html.includes(`href="${link.url}"`), `${site.id}: ${link.label} is linked`);
  }
});

test('the two sites do not share output', () => {
  for (const site of config.sites) {
    const others = config.sites.filter((other) => other.id !== site.id);
    for (const other of others) {
      const prefixes = other.blogs.map((blog) => blog.prefix).filter((prefix) => prefix !== '');
      for (const prefix of prefixes) {
        if (site.blogs.some((blog) => blog.prefix === prefix)) continue;
        assert.ok(!existsSync(join(dist, site.id, prefix)), `${prefix}/ of ${other.id} is not in ${site.id}`);
      }
      if (existsSync(join(other.contentDir, 'home.md')) && other.links.length > 0) {
        assert.ok(!fold(output(site.id, 'index.html')).includes(fold(homeSentence(other))), `${site.id} lacks the home text of ${other.id}`);
      }
    }
  }
});

test('the ba3a home page keeps the compact list of the latest posts, with no body', () => {
  const site = config.sites.find((candidate) => candidate.theme.endsWith(`${sep}ba3a`));
  assert.ok(site, 'a site uses the ba3a theme');
  const siteDir = join(dist, site.id);
  const manifest = readManifest(siteDir);
  const html = readPage(siteDir, 'index.html');
  const section = /<section class="latest-posts">([\s\S]*?)<\/section>/.exec(html)?.[1];
  assert.ok(section, 'the home page has a latest posts section');
  const items = section.match(/<li class="post-item">/g) ?? [];
  const links = [...section.matchAll(/<h3><a href="([^"]+)">[^<]+<\/a><\/h3>/g)].map((match) => match[1]);
  assert.ok(items.length >= 1 && items.length <= manifest.posts.length, 'the newest posts are listed');
  assert.equal(links.length, items.length, 'every item has a title that links to a post');
  for (const url of links) assert.ok(manifest.posts.some((post) => post.url === url), `${url} is a post`);
  assert.equal((section.match(/<time datetime="[^"]+">[^<]+<\/time>/g) ?? []).length, items.length, 'every item has its date');
  for (const post of manifest.posts) assert.ok(!html.includes(readPostSource(sourceOf(post)).sentence), `${post.url}: no text of the body`);
  assert.doesNotMatch(html, /class="post-body"/);
  assert.doesNotMatch(section, /post-tags|reading-time/, 'no tags or reading time');
});

for (const site of config.sites) {
  const id = site.id;
  const siteDir = join(dist, id);
  const base = site.baseUrl;

  test(`${id}: the pages have the language of the site`, () => {
    const files = ['index.html', `${blogUrl(site).slice(1)}index.html`, '404.html'];
    for (const file of files) {
      assert.ok(output(id, file).includes(`<html lang="${site.lang}">`), `${file} is in ${site.lang}`);
    }
  });

  test(`${id}: the blog index, its feed, the 404 page and the sitemap are written`, () => {
    const index = blogUrl(site);
    const page = output(id, `${index.slice(1)}index.html`);
    assert.ok(page.includes(`<link rel="canonical" href="${base}${index}">`), 'the blog index has its canonical URL');

    const feed = output(id, `${index.slice(1)}feed.xml`);
    assert.match(feed, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/);
    assert.ok(feed.includes(`${base}${index}feed.xml`), 'the feed names its own URL');

    output(id, '404.html');
    const sitemap = output(id, 'sitemap.xml');
    assert.ok(sitemap.includes(`<loc>${base}/</loc>`), 'the sitemap lists the home page');
    assert.ok(sitemap.includes(`<loc>${base}${index}</loc>`), 'the sitemap lists the blog index');
    assert.ok(output(id, 'robots.txt').includes(`${base}/sitemap.xml`), 'robots.txt names the sitemap');
  });

  test(`${id}: the site sets the icon, the favicon and the touch icon, and no logo`, () => {
    assert.ok(site.icon, 'an icon is set');
    assert.ok(site.favicon, 'a favicon is set');
    assert.ok(site.appleTouchIcon, 'a touch icon is set');
    assert.ok(!site.logo, 'no logo is set');
  });

  test(`${id}: every feed has the absolute URL of the site icon and no logo`, async () => {
    const feeds = feedFiles(siteDir);
    for (const blog of site.blogs) {
      const feed = blog.prefix === '' ? 'feed.xml' : `${blog.prefix}/feed.xml`;
      assert.ok(feeds.includes(feed), `${feed} is among the feeds`);
    }
    const icon = `${base}/${site.icon}`;
    for (const feed of feeds) {
      const xml = output(id, feed);
      assert.equal(
        [...xml.matchAll(/<icon>([^<]*)<\/icon>/g)].map((match) => match[1]).join(),
        icon,
        `${id}/${feed} has one <icon>, the site icon`,
      );
      assert.doesNotMatch(xml, /<logo[ >]/, `${id}/${feed} has no <logo>`);
    }

    const file = join(siteDir, ...String(site.icon).split('/'));
    assert.ok(existsSync(file), `${id}/${site.icon} is in the output`);
    const meta = await sharp(file).metadata();
    assert.equal(meta.format, 'png');
    assert.equal(meta.width, meta.height, 'the icon is square');
    assert.ok((meta.width ?? 0) >= 128, `the icon is at least 128 px (${meta.width})`);
  });

  test(`${id}: /favicon.ico and /apple-touch-icon.png are the brand files of the theme`, () => {
    for (const name of ['favicon.ico', 'apple-touch-icon.png']) {
      const served = join(siteDir, name);
      assert.ok(existsSync(served), `${id}/${name} is at the root of the output`);
      assert.ok(
        readFileSync(served).equals(readFileSync(join(site.theme, 'assets', 'brand', name))),
        `${id}/${name} is byte-identical to the theme's assets/brand/${name}`,
      );
    }
  });

  test(`${id}: the blog sets index: full and no post sets its own index`, () => {
    for (const blog of site.blogs) assert.deepEqual(blog.index, { type: 'full', pageSize: null }, `blog ${blog.id}`);
    for (const blog of site.blogs) {
      for (const file of markdownFiles(blog.dir)) {
        const front = /^---\r?\n([^]*?)\r?\n---/.exec(readFileSync(file, 'utf8'))?.[1] ?? '';
        assert.doesNotMatch(front, /^index\s*:/m, `${relative(fixtureDir, file)} sets no index`);
      }
    }
    const manifest = readManifest(siteDir);
    assert.ok(manifest.posts.length > 0, 'the site has published posts');
    for (const post of manifest.posts) assert.equal(post.index, 'full', `${post.url} is shown in full`);
  });

  test(`${id}: the blog index, every tag page and every series page show the whole body of every post they list`, () => {
    const manifest = readManifest(siteDir);
    const pages = listPages(manifest, site.blogs);
    assert.ok(pages.some((page) => page.type === 'blog-index'), 'the blog index is checked');
    assert.ok(pages.some((page) => page.type === 'tag'), 'tag pages are checked');
    for (const page of pages) assertFullPosts(page.url, readPage(siteDir, page.file), page.posts, sourceOf);
  });

  test(`${id}: the search index keeps one hit per post: the post pages are indexed, the list pages are not`, () => {
    const manifest = readManifest(siteDir);
    for (const post of manifest.posts) {
      const html = readPage(siteDir, post.file);
      assert.equal((html.match(/data-pagefind-body/g) ?? []).length, 1, `${post.url} is indexed once`);
    }
    for (const page of manifest.pages.filter((candidate) => ['blog-index', 'tag', 'series', 'tag-index', 'search', 'not-found'].includes(candidate.type))) {
      assert.doesNotMatch(readPage(siteDir, page.file), /data-pagefind-body/, `${page.url} is not indexed`);
    }
  });

  test(`${id}: the post pages keep their own table of contents, and their heading ids reach the list page behind the slug`, () => {
    const manifest = readManifest(siteDir);
    const list = readPage(siteDir, listPages(manifest, site.blogs)[0].file);
    for (const post of manifest.posts) {
      const html = readPage(siteDir, post.file);
      const { headings } = readPostSource(sourceOf(post));
      if (headings.filter((heading) => heading.level === 2).length >= 3) {
        assert.match(html, /class="toc"/, `${post.url} has a table of contents`);
      }
      // A heading of the body keeps its id on the list page, behind the slug of its post.
      for (const match of html.matchAll(/<h[2-6] id="([^"]+)">/g)) {
        assert.ok(list.includes(`id="${post.slug}-${match[1]}"`), `${post.url}: #${match[1]} is #${post.slug}-${match[1]} on the list page`);
      }
    }
  });

  test(`${id}: the 404, search and tag-tree pages show no post`, () => {
    const manifest = readManifest(siteDir);
    for (const page of manifest.pages.filter((candidate) => ['tag-index', 'search', 'not-found'].includes(candidate.type))) {
      const main = mainOf(readPage(siteDir, page.file));
      assert.doesNotMatch(main, /post-body|post-list|post-item/, `${page.url} lists no post`);
      for (const post of manifest.posts) assert.ok(!main.includes(readPostSource(sourceOf(post)).sentence), `${page.url} has no text of ${post.slug}`);
    }
  });
}
