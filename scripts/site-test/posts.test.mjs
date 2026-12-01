// Assertions about the posts of the fixture site and the pages built from them. They read the
// output of `npm run test:sites` (`.cache/test-fixture-dist/production` and `/preview`), the
// fixture `coffer.yaml` and the fixture sources. They run no build and restore no photos.
// Every expected value is taken from the sources or the configuration, never from a copy here.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import exifr from 'exifr';
import { parse as parseYaml } from 'yaml';
import {
  CONFIG_FILE_NAME,
  MANIFEST_FILE_NAME,
  createPolicyResolver,
  discoverPosts,
  loadConfig,
  loadSeriesMeta,
  loadTagMeta,
  tagName,
  tagPaths,
} from 'coffer';

import { assertFullPosts, listPages, mainOf, readManifest } from './lib/full-posts.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtureDir = join(root, 'scripts', 'site-test', 'fixtures', 'site');
const dist = join(root, '.cache', 'test-fixture-dist');
const config = loadConfig({ configPath: join(fixtureDir, CONFIG_FILE_NAME) });

/** The shortest outline the engine gives a table of contents (DEFAULT_TOC_MIN_HEADINGS of the engine). */
const TOC_MIN_HEADINGS = 4;

/** @typedef {'production' | 'preview'} Mode */

/**
 * @param {Mode} mode
 * @param {string} siteId
 * @returns {string} The output folder of the site.
 */
function outDir(mode, siteId) {
  const dir = join(dist, mode, siteId);
  assert.ok(existsSync(dir), `${dir} exists (run "npm run test:sites")`);
  return dir;
}

/**
 * @param {Mode} mode
 * @param {string} siteId
 * @param {string} file Path inside the output, with `/`.
 * @returns {string}
 */
function page(mode, siteId, file) {
  const path = join(outDir(mode, siteId), ...file.split('/'));
  assert.ok(existsSync(path), `${mode}/${siteId}/${file} exists`);
  return readFileSync(path, 'utf8');
}

/** @param {string} text @returns {string} The text with the characters the typography changes folded to plain ones. */
function fold(text) {
  return text
    .replace(/[  ]/g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”„«»]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** @param {string} text @returns {number} How many times the pattern occurs. */
const countOf = (text, /** @type {RegExp} */ pattern) => (text.match(pattern) ?? []).length;

/**
 * What the sources say about every post of every blog of the fixture.
 *
 * @typedef {ReturnType<typeof describePost>} PostInfo
 */

/**
 * @param {import('coffer').SiteConfig} site
 * @param {import('coffer').SiteConfig['blogs'][number]} blog
 * @param {import('coffer').Post} post
 */
function describePost(site, blog, post) {
  const body = post.body.replace(/\r\n/g, '\n');
  const outside = body.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1\s*$/gm, '');
  const carousels = [...outside.matchAll(/^:::carousel[^\n]*\n([\s\S]*?)^:::\s*$/gm)].map((match) => match[1]);
  const images = [...outside.matchAll(/^!\[([^\]]*)\]\(([^)\s]+)(?: "([^"]*)")?\)\s*$/gm)].map((match) => ({ alt: match[1], src: match[2], caption: match[3] ?? null }));
  const prefix = blog.prefix === '' ? '' : `${blog.prefix}/`;
  return {
    site,
    blog,
    post,
    url: `/${prefix}${post.slug}/`,
    file: `${prefix}${post.slug}/index.html`,
    source: `${blog.dir}/${post.slug}/index.md`,
    carousels: carousels.length,
    slides: carousels.reduce((sum, block) => sum + countOf(block, /^!\[/gm), 0),
    images,
    captions: images.filter((image) => image.caption !== null).map((image) => /** @type {string} */ (image.caption)),
    fences: [...body.matchAll(/^(```|~~~)([^\n]*)\n[\s\S]*?^\1\s*$/gm)].map((match) => match[2].trim()),
    headings: countOf(outside, /^#{2,3}\s+\S/gm),
  };
}

/** The sites of the fixture with the posts of each blog. */
const sites = config.sites.map((site) => ({
  site,
  blogs: site.blogs.map((blog) => {
    const posts = discoverPosts(blog.dir, { timezone: site.timezone }).map((post) => describePost(site, blog, post));
    return { blog, posts, tags: loadTagMeta(blog.dir).meta, series: loadSeriesMeta(blog.dir).meta };
  }),
}));

/** @param {PostInfo[]} posts @param {Mode} mode @returns {PostInfo[]} The posts that the build of the mode publishes. */
const shownIn = (posts, mode) => (mode === 'preview' ? posts : posts.filter((info) => !info.post.draft));

/** @type {Mode[]} */
const MODES = ['production', 'preview'];

/** The `tags` segment of the URLs of a site. */
const tagsSegment = (/** @type {import('coffer').SiteConfig} */ site) => site.urls?.tags ?? 'tags';
const seriesSegment = (/** @type {import('coffer').SiteConfig} */ site) => site.urls?.series ?? 'series';

test('the fixture has what these tests need: drafts, a series, a carousel, code, an outline and a policy subtree', () => {
  for (const { site, blogs } of sites) {
    for (const { blog, posts, tags } of blogs) {
      const label = `${site.id}/${blog.id}`;
      assert.ok(posts.some((info) => info.post.draft), `${label}: a draft`);
      assert.ok(posts.some((info) => !info.post.draft), `${label}: a published post`);
      assert.ok(posts.some((info) => info.carousels > 0 && info.captions.length > 0), `${label}: a carousel with captions`);
      assert.ok(posts.some((info) => info.fences.length > 0 && info.headings >= TOC_MIN_HEADINGS), `${label}: code and an outline`);
      assert.ok(posts.some((info) => info.post.series), `${label}: a series`);
      assert.ok([...tags.values()].some((meta) => meta.location === 'keep'), `${label}: a subtree that keeps the location`);
    }
  }
});

describe('drafts', () => {
  for (const { site, blogs } of sites) {
    for (const { blog, posts } of blogs) {
      const drafts = posts.filter((info) => info.post.draft);
      const feed = `${blog.prefix === '' ? '' : `${blog.prefix}/`}feed.xml`;

      test(`${site.id}/${blog.id}: the production build leaves the drafts out of pages, lists, feed, sitemap and manifest`, () => {
        const manifest = readManifest(outDir('production', site.id));
        const lists = [page('production', site.id, `${blog.prefix === '' ? '' : `${blog.prefix}/`}index.html`), page('production', site.id, feed), page('production', site.id, 'sitemap.xml')];
        assert.equal(manifest.posts.filter((entry) => entry.blog === blog.id).length, posts.length - drafts.length);
        for (const { post, url, file, source } of drafts) {
          assert.ok(!existsSync(join(outDir('production', site.id), ...file.split('/'))), `no page for ${post.slug}`);
          assert.ok(!manifest.posts.some((entry) => entry.url === url), `${post.slug} is not in the manifest`);
          for (const list of lists) assert.ok(!list.includes(url), `${url} is in no list, feed or sitemap`);
          assert.ok(!manifest.pages.some((entry) => entry.url === url), `${source}: no manifest page`);
        }
        assert.equal(JSON.parse(readFileSync(join(outDir('production', site.id), MANIFEST_FILE_NAME), 'utf8')).drafts, false);
      });

      test(`${site.id}/${blog.id}: the preview build shows every draft, with a draft note, and publishes no note on other posts`, () => {
        const manifest = readManifest(outDir('preview', site.id));
        assert.equal(/** @type {any} */ (manifest).drafts, true);
        const index = page('preview', site.id, `${blog.prefix === '' ? '' : `${blog.prefix}/`}index.html`);
        for (const info of posts) {
          const entry = manifest.posts.find((candidate) => candidate.url === info.url);
          assert.ok(entry, `${info.post.slug} is in the preview manifest`);
          assert.equal(/** @type {any} */ (entry).draft, info.post.draft);
          assert.ok(index.includes(info.url), `the preview index links ${info.url}`);
          const html = page('preview', site.id, info.file);
          assert.equal(html.includes('preview-banner-draft'), info.post.draft, `${info.post.slug}: the draft note appears on drafts only`);
          assert.ok(html.includes('<h1'), `${info.post.slug}: has a title`);
        }
      });

      test(`${site.id}/${blog.id}: the production sitemap and feed name every published post`, () => {
        for (const { url, post } of shownIn(posts, 'production')) {
          assert.ok(page('production', site.id, 'sitemap.xml').includes(`${site.baseUrl}${url}`), `sitemap: ${post.slug}`);
          assert.ok(page('production', site.id, feed).includes(url), `feed: ${post.slug}`);
        }
      });
    }
  }
});

describe('series blocks', () => {
  for (const { site, blogs } of sites) {
    for (const { blog, posts, series } of blogs) {
      for (const mode of MODES) {
        test(`${site.id}/${blog.id} (${mode}): a post of a series has a block at the top and at the end, with its series name and its neighbours`, () => {
          const shown = shownIn(posts, mode);
          const groups = Map.groupBy(
            shown.filter((info) => info.post.series),
            (info) => info.post.series,
          );
          assert.ok(groups.size > 0, 'a series is shown');
          const manifest = readManifest(outDir(mode, site.id));
          for (const [slug, members] of groups) {
            const ordered = members.toSorted((a, b) => (a.post.seriesPosition ?? 0) - (b.post.seriesPosition ?? 0));
            const name = series.get(slug)?.name;
            assert.ok(name, `series.yaml names ${slug}`);
            const seriesUrl = `/${blog.prefix === '' ? '' : `${blog.prefix}/`}${seriesSegment(site)}/${slug}/`;
            const entry = manifest.series.find((candidate) => candidate.url === seriesUrl);
            assert.ok(entry, `${seriesUrl} is a series of the manifest`);
            assert.deepEqual(entry.posts, ordered.map((info) => info.url), 'the series lists its parts in order');
            const listing = page(mode, site.id, `${seriesUrl.slice(1)}index.html`);
            assert.ok(fold(listing).includes(fold(name)), 'the series page shows the name');
            for (const info of ordered) assert.ok(listing.includes(`href="${info.url}"`), `the series page links ${info.url}`);

            ordered.forEach((info, index) => {
              const html = page(mode, site.id, info.file);
              const blocks = html.match(/<nav class="series-nav series-nav-(?:top|bottom)"[\s\S]*?<\/nav>/g) ?? [];
              assert.equal(blocks.length, 2, `${info.post.slug}: a block at the top and one at the end`);
              assert.ok(html.indexOf('series-nav-top') < html.indexOf('series-nav-bottom'));
              for (const block of blocks) {
                assert.ok(fold(block).includes(fold(name)), `${info.post.slug}: the block names the series`);
                assert.ok(block.includes(`href="${seriesUrl}"`), `${info.post.slug}: the block links the series page`);
                assert.equal(block.includes(`rel="prev" href="${ordered[index - 1]?.url}"`), index > 0, `${info.post.slug}: previous part`);
                assert.equal(block.includes(`rel="next" href="${ordered[index + 1]?.url}"`), index < ordered.length - 1, `${info.post.slug}: next part`);
              }
              const own = manifest.posts.find((candidate) => candidate.url === info.url);
              assert.deepEqual(own?.series && { slug: own.series.slug, number: own.series.number, count: own.series.count }, { slug, number: index + 1, count: ordered.length });
            });
          }
          for (const info of shown.filter((candidate) => !candidate.post.series)) {
            assert.doesNotMatch(page(mode, site.id, info.file), /series-nav/, `${info.post.slug}: no block without a series`);
          }
        });
      }
    }
  }
});

describe('carousels and captions', () => {
  for (const { site, blogs } of sites) {
    for (const { blog, posts } of blogs) {
      test(`${site.id}/${blog.id}: each carousel, slide, image and caption of the source is on the page, with alt text and a size`, () => {
        for (const info of shownIn(posts, 'preview')) {
          const html = page('preview', site.id, info.file);
          const label = info.post.slug;
          assert.equal(countOf(html, /<section class="carousel"/g), info.carousels, `${label}: carousels`);
          assert.equal(countOf(html, /<li class="carousel-slide">/g), info.slides, `${label}: slides`);
          assert.equal(countOf(html, /<figcaption>/g), info.captions.length, `${label}: captions`);
          const text = fold(html);
          for (const caption of info.captions) assert.ok(text.includes(fold(`<figcaption>${caption}</figcaption>`)), `${label}: caption "${caption}"`);
          for (const label2 of [...info.post.body.matchAll(/^:::carousel\[([^\]]+)\]/gm)].map((match) => match[1])) {
            assert.ok(text.includes(`aria-label="${fold(label2)}"`), `${label}: the carousel "${label2}" is named`);
          }
          const tags = html.match(/<img\b[^>]*>/g) ?? [];
          assert.equal(tags.length, info.images.length, `${label}: one img per image of the source`);
          for (const tag of tags) {
            assert.match(tag, /\balt="[^"]+"/, `${label}: ${tag}`);
            assert.match(tag, /\bwidth="\d+"/);
            assert.match(tag, /\bheight="\d+"/);
          }
          for (const image of info.images) assert.ok(text.includes(fold(`alt="${image.alt}"`)), `${label}: alt text of ${image.src}`);
        }
      });
    }
  }
});

describe('code and the table of contents', () => {
  for (const { site, blogs } of sites) {
    for (const { blog, posts } of blogs) {
      test(`${site.id}/${blog.id}: fenced code is highlighted in both colour themes, and long posts have a table of contents`, () => {
        for (const info of shownIn(posts, 'preview')) {
          const html = page('preview', site.id, info.file);
          const label = info.post.slug;
          assert.equal(countOf(html, /<pre class="shiki /g), info.fences.length, `${label}: one highlighted block per fence`);
          if (info.fences.length > 0) {
            assert.match(html, /<pre class="shiki shiki-themes [\w-]+ [\w-]+"/, `${label}: a light and a dark theme`);
            assert.match(html, /--shiki-light:#[0-9A-Fa-f]{6}/, `${label}: light colours`);
            assert.match(html, /--shiki-dark:#[0-9A-Fa-f]{6}/, `${label}: dark colours`);
          }
          const toc = html.match(/<details class="toc">[\s\S]*?<\/details>/)?.[0];
          assert.equal(toc !== undefined, info.headings >= TOC_MIN_HEADINGS, `${label}: a table of contents exactly when the post has ${TOC_MIN_HEADINGS} or more headings (${info.headings})`);
          if (toc) assert.equal(countOf(toc, /<li class="toc-depth-\d">/g), info.headings, `${label}: the outline lists every heading`);
        }
      });
    }
  }
});

describe('project blocks', () => {
  for (const { site, blogs } of sites) {
    if (!site.projects) continue;
    const projectsDir = site.projects.dir;
    const projects = readdirSync(projectsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({ slug: entry.name, ...parseYaml(readFileSync(join(projectsDir, entry.name, 'project.yaml'), 'utf8')) }));
    const projectsUrl = site.urls?.projects ?? 'made';
    for (const { blog, posts } of blogs) {
      test(`${site.id}/${blog.id}: a post carries a block, a badge and a link for each project whose tag it has`, () => {
        let found = 0;
        for (const info of posts) {
          const html = page('preview', site.id, info.file);
          const expected = projects.filter((project) => project.tag && info.post.tags.includes(project.tag));
          assert.equal(countOf(html, /<section class="project-block"/g), expected.length, `${info.post.slug}: project blocks`);
          assert.equal(countOf(html, /class="project-badge"/g), expected.length, `${info.post.slug}: project badges`);
          for (const project of expected) {
            found += 1;
            const url = `/${projectsUrl}/${project.slug}/`;
            assert.ok(html.includes(`class="project-block-title"><a href="${url}">${project.name}</a>`), `${info.post.slug}: block of ${project.slug}`);
            assert.ok(html.includes(`<a class="project-badge" href="${url}">${project.name}</a>`), `${info.post.slug}: badge of ${project.slug}`);
            const projectPage = page('preview', site.id, `${projectsUrl}/${project.slug}/index.html`);
            assert.ok(projectPage.includes(info.url), `${project.slug}: the project page links the post ${info.url}`);
          }
        }
        assert.ok(found > 0, 'a post of the blog has a project tag');
      });
    }
  }
});

describe('tags', () => {
  for (const { site, blogs } of sites) {
    for (const { blog, posts, tags } of blogs) {
      const prefix = blog.prefix === '' ? '' : `${blog.prefix}/`;
      for (const mode of MODES) {
        test(`${site.id}/${blog.id} (${mode}): every tag and every parent of it has a page that lists its posts, and the tag tree shows display names`, () => {
          const shown = shownIn(posts, mode);
          /** @type {Map<string, PostInfo[]>} */
          const byPath = new Map();
          for (const info of shown) {
            for (const tag of info.post.tags) {
              for (const path of tagPaths(tag)) byPath.set(path, [...(byPath.get(path) ?? []), info]);
            }
          }
          assert.ok([...byPath.keys()].some((path) => path.includes('/')), 'a hierarchical tag is used');
          const tree = fold(page(mode, site.id, `${prefix}${tagsSegment(site)}/index.html`));
          const manifest = readManifest(outDir(mode, site.id));
          assert.deepEqual(
            manifest.tags.filter((entry) => entry.blog === blog.id).map((entry) => entry.path).sort(),
            [...byPath.keys()].sort(),
            'the manifest lists the tags of the shown posts and their parents',
          );
          for (const [path, members] of byPath) {
            const html = page(mode, site.id, `${prefix}${tagsSegment(site)}/${path}/index.html`);
            const name = fold(tagName(path, tags));
            assert.ok(tree.includes(`href="/${prefix}${tagsSegment(site)}/${path}/">${name}</a>`), `the tag tree shows "${name}" for ${path}`);
            assert.ok(fold(html).includes(name), `the page of ${path} shows "${name}"`);
            for (const info of new Set(members)) assert.ok(html.includes(`href="${info.url}"`), `${path} lists ${info.url}`);
            const description = tags.get(path)?.description;
            if (description) assert.ok(fold(html).includes(fold(description)), `${path}: the description`);
          }
          for (const info of shown) {
            const html = page(mode, site.id, info.file);
            const list = html.match(/<ul class="post-tags"[\s\S]*?<\/ul>/)?.[0] ?? '';
            for (const tag of info.post.tags) {
              assert.ok(fold(list).includes(`href="/${prefix}${tagsSegment(site)}/${tag}/">${fold(tagName(tag, tags))}</a>`), `${info.post.slug}: tag ${tag} with its display name`);
            }
          }
          if (mode === 'production') {
            const used = new Set(posts.flatMap((info) => info.post.tags.flatMap(tagPaths)));
            for (const path of used) {
              if (byPath.has(path)) continue;
              assert.ok(!existsSync(join(outDir(mode, site.id), ...`${prefix}${tagsSegment(site)}/${path}/index.html`.split('/'))), `${path}: only drafts use it, so it has no page`);
            }
          }
        });
      }
    }
  }
});

describe('full posts on list pages', () => {
  for (const { site, blogs } of sites) {
    for (const mode of MODES) {
      test(`${site.id} (${mode}): the blog index, every tag page and every series page show the whole body of every post`, () => {
        const manifest = readManifest(outDir(mode, site.id));
        const pages = listPages(manifest, site.blogs);
        assert.deepEqual([...new Set(pages.map((candidate) => candidate.type))].sort(), ['blog-index', 'series', 'tag']);
        for (const candidate of pages) {
          assertFullPosts(`${mode}/${site.id}${candidate.url}`, page(mode, site.id, candidate.file), candidate.posts, (post) => readFileSync(join(fixtureDir, post.source), 'utf8'));
        }
        for (const { blog, posts } of blogs) {
          const index = pages.find((candidate) => candidate.type === 'blog-index' && candidate.posts.some((post) => post.blog === blog.id));
          assert.deepEqual(index?.posts.map((post) => post.slug).sort(), shownIn(posts, mode).map((info) => info.post.slug).sort(), `${blog.id}: the index lists the shown posts`);
        }
      });
    }

    test(`${site.id}: on a series page the carousels, captions and code blocks of each post stay whole, without a table of contents`, () => {
      const manifest = readManifest(outDir('preview', site.id));
      for (const { blog, posts } of blogs) {
        for (const entry of manifest.series.filter((candidate) => candidate.blog === blog.id)) {
          const html = page('preview', site.id, entry.file);
          const members = posts.filter((info) => entry.posts.includes(info.url));
          const sum = (/** @type {(info: PostInfo) => number} */ pick) => members.reduce((total, info) => total + pick(info), 0);
          assert.equal(countOf(html, /<li class="carousel-slide">/g), sum((info) => info.slides), `${entry.url}: slides`);
          assert.equal(countOf(html, /<figcaption>/g), sum((info) => info.captions.length), `${entry.url}: captions`);
          assert.equal(countOf(html, /<pre class="shiki /g), sum((info) => info.fences.length), `${entry.url}: code blocks`);
          assert.doesNotMatch(mainOf(html), /class="toc"/, `${entry.url}: the table of contents stays on the post page`);
        }
      }
    });
  }
});

describe('the location policy', () => {
  /**
   * Fails when published picture bytes carry a position or a camera.
   *
   * @param {Uint8Array} bytes
   * @param {string} label
   * @param {{ location: boolean, camera: boolean }} stripped What the policy removes.
   */
  async function assertClean(bytes, label, stripped) {
    const found = await exifr.parse(bytes, { gps: true, tiff: true, ifd0: true, exif: true, xmp: true, iptc: true }).catch(() => undefined);
    if (stripped.location) {
      assert.equal(found?.latitude, undefined, `${label} has no latitude`);
      assert.equal(found?.longitude, undefined, `${label} has no longitude`);
    }
    if (stripped.camera) {
      assert.equal(found?.Make, undefined, `${label} has no camera make`);
      assert.equal(found?.Model, undefined, `${label} has no camera model`);
    }
  }

  test('the check fails on a picture that carries a position or a camera: the source photos do', async () => {
    const [{ site, blogs }] = sites;
    const posts = blogs.flatMap(({ posts: list }) => list);
    const photo = posts.flatMap((info) => info.images.map((image) => join(info.post.dir, image.src))).find((path) => existsSync(path));
    assert.ok(photo, `${site.id} has a photo`);
    const bytes = readFileSync(photo);
    await assert.rejects(() => assertClean(bytes, 'the source photo', { location: true, camera: false }), /latitude/);
    await assert.rejects(() => assertClean(bytes, 'the source photo', { location: false, camera: true }), /camera make/);
  });

  for (const { site, blogs } of sites) {
    for (const mode of MODES) {
      test(`${site.id} (${mode}): published images outside the keep subtree carry no position or camera, those inside follow the policy`, async () => {
        const manifest = /** @type {any} */ (readManifest(outDir(mode, site.id)));
        let stripped = 0;
        let kept = 0;
        for (const { blog, posts, tags } of blogs) {
          const resolve_ = createPolicyResolver({ site: site.location, tags, tagsFile: 'tags.yaml' });
          for (const info of shownIn(posts, mode)) {
            const policy = resolve_({ file: info.source, tags: info.post.tags, location: info.post.location, camera: info.post.camera, images: new Map() });
            const images = manifest.images.filter((/** @type {any} */ image) => image.post === info.url);
            assert.equal(images.length, info.images.length, `${blog.id}/${info.post.slug}: every image of the source is published`);
            for (const image of images) {
              const label = `${mode}/${site.id}: ${info.post.slug}/${image.source}`;
              assert.equal(image.policy.location.value, policy.location.value, `${label}: location policy`);
              assert.equal(image.policy.camera.value, policy.camera.value, `${label}: camera policy`);
              const original = resolve(fixtureDir, image.source);
              const source = await exifr.parse(readFileSync(original), { gps: true, tiff: true, ifd0: true });
              assert.equal(typeof source?.latitude, 'number', `${label}: the original has a position`);
              assert.ok(source?.Make && source?.Model, `${label}: the original has a camera`);
              const stripsLocation = policy.location.value === 'strip';
              const stripsCamera = policy.camera.value === 'strip';
              assert.equal(image.gps === null, stripsLocation, `${label}: the manifest position follows the policy`);
              assert.equal(image.camera === null, stripsCamera, `${label}: the manifest camera follows the policy`);
              if (stripsLocation) stripped += 1;
              else kept += 1;
              for (const output of image.outputs) {
                const path = join(outDir(mode, site.id), ...output.file.split('/'));
                assert.ok(statSync(path).size > 0, `${label}: ${output.file} is not empty`);
                if (stripsLocation || stripsCamera) await assertClean(readFileSync(path), `${label}: ${output.file}`, { location: stripsLocation, camera: stripsCamera });
              }
            }
          }
        }
        assert.ok(stripped > 0, 'an image outside the keep subtree is published');
        assert.ok(kept > 0, 'an image inside the keep subtree is published');
      });
    }

    test(`${site.id}: every published JPEG and WebP of the site is clean unless a post of the keep subtree uses it`, async () => {
      const manifest = /** @type {any} */ (readManifest(outDir('preview', site.id)));
      const allowed = new Set(manifest.images.filter((/** @type {any} */ image) => image.gps !== null || image.camera !== null).flatMap((/** @type {any} */ image) => image.outputs.map((/** @type {any} */ output) => output.file)));
      const base = join(outDir('preview', site.id), 'img');
      /** @param {string} dir @returns {string[]} */
      const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));
      const files = walk(base).filter((file) => /\.(jpe?g|webp)$/i.test(file));
      assert.ok(files.length > 0, 'the site publishes pictures');
      for (const file of files) {
        const name = file.slice(outDir('preview', site.id).length + 1).split('\\').join('/');
        if (allowed.has(name)) continue;
        await assertClean(readFileSync(file), name, { location: true, camera: true });
      }
    });
  }

  test('the build report lists exactly the posts that publish an exact position, and has no error', () => {
    const report = JSON.parse(readFileSync(join(fixtureDir, '.coffer', 'report.json'), 'utf8'));
    assert.deepEqual(report.errors, []);
    for (const { site, blogs } of sites) {
      const manifest = /** @type {any} */ (readManifest(outDir('production', site.id)));
      const expected = [];
      for (const { posts } of blogs) {
        for (const info of shownIn(posts, 'production')) {
          const exact = manifest.images.filter((/** @type {any} */ image) => image.post === info.url && image.gps?.precision === 'exact');
          if (exact.length > 0) expected.push({ site: site.id, file: `${site.contentDir.slice(fixtureDir.length + 1).split('\\').join('/')}/${info.source.slice(site.contentDir.length + 1)}`, images: exact.length });
        }
      }
      const listed = report.exactLocations.filter((/** @type {{ site: string }} */ entry) => entry.site === site.id);
      assert.deepEqual(
        listed.map((/** @type {any} */ entry) => ({ ...entry })).sort((a, b) => a.file.localeCompare(b.file)),
        expected.sort((a, b) => a.file.localeCompare(b.file)),
      );
    }
  });
});

describe('static accessibility and weight checks', () => {
  for (const { site, blogs } of sites) {
    for (const { blog, posts } of blogs) {
      const shown = shownIn(posts, 'preview');

      test(`${site.id}/${blog.id}: one h1, no skipped heading level, one main landmark the skip link reaches, and a name for every link, button and nav`, () => {
        for (const info of shown) {
          const html = page('preview', site.id, info.file);
          const label = info.file;
          const levels = [...mainOf(html).matchAll(/<h([1-6])\b/g)].map((match) => Number(match[1]));
          assert.equal(levels.filter((level) => level === 1).length, 1, `${label}: one h1`);
          levels.forEach((level, index) => {
            if (index > 0) assert.ok(level <= levels[index - 1] + 1, `${label}: h${level} follows h${levels[index - 1]}`);
          });
          assert.equal(countOf(html, /<main\b/g), 1, `${label}: one main`);
          assert.match(html, /<a class="skip-link" href="#main">/);
          assert.match(html, /<main id="main"/);
          assert.match(html, new RegExp(`<html lang="${blog.lang}"`));
          assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
          assert.match(html, /<title>[^<]+<\/title>/);
          assert.deepEqual(html.match(/<a\b[^>]*>\s*<\/a>/g) ?? [], [], `${label}: no empty link`);
          assert.deepEqual(html.match(/<button\b[^>]*>\s*<\/button>/g) ?? [], [], `${label}: no empty button`);
          for (const nav of html.match(/<nav\b[^>]*>/g) ?? []) assert.match(nav, /aria-label="[^"]+"/, `${label}: every nav is named`);
        }
      });

      test(`${site.id}/${blog.id}: only the first image loads at once and the rest are lazy`, () => {
        for (const info of shown) {
          const images = page('preview', site.id, info.file).match(/<img\b[^>]*>/g) ?? [];
          assert.equal(images.length, info.images.length, `${info.file}: images`);
          if (images.length === 0) continue;
          assert.doesNotMatch(images[0], /loading=/, `${info.file}: the first image is eager`);
          for (const image of images.slice(1)) assert.match(image, /loading="lazy"/, `${info.file}: later images are lazy`);
          const first = /<img src="([^"]+)"/.exec(images[0])?.[1] ?? '';
          const bytes = statSync(join(outDir('preview', site.id), ...first.split('/').filter(Boolean))).size;
          assert.ok(bytes < 60 * 1024, `${info.file}: the first image is ${bytes} bytes`);
        }
      });

      test(`${site.id}/${blog.id}: scripts are deferred, the inline script in the head is short, and the page stays light`, () => {
        for (const info of shown) {
          const html = page('preview', site.id, info.file);
          const head = html.slice(0, html.indexOf('</head>'));
          for (const script of head.match(/<script\b[^>]*>[\s\S]*?<\/script>/g) ?? []) {
            const open = /<script\b[^>]*>/.exec(script)?.[0] ?? '';
            if (/\bsrc=/.test(open)) assert.match(open, /\bdefer\b/, `${info.file}: external scripts are deferred`);
            else assert.ok(script.length < 2000, `${info.file}: the inline script in the head is short`);
          }
          for (const script of html.match(/<script\b[^>]*\bsrc="[^"]+"[^>]*>/g) ?? []) assert.match(script, /\b(defer|async)\b/, `${info.file}: ${script}`);
          assert.ok(Buffer.byteLength(html) < 40 * 1024, `${info.file}: the page is ${Buffer.byteLength(html)} bytes`);
          const styles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((match) => match[1]);
          const weight = styles.reduce((sum, href) => sum + statSync(join(outDir('preview', site.id), ...href.split('/').filter(Boolean))).size, 0);
          assert.ok(weight < 256 * 1024, `${info.file}: the style sheets weigh ${weight} bytes`);
        }
      });

      test(`${site.id}/${blog.id}: the viewer, carousel and share scripts are present when the page needs them and only then`, () => {
        for (const info of shown) {
          const html = page('preview', site.id, info.file);
          assert.equal(html.includes('<script src="/assets/viewer.js" defer>'), info.images.length > 0, `${info.file}: viewer`);
          assert.equal(html.includes('<script src="/assets/carousel.js" defer>'), info.carousels > 0, `${info.file}: carousel`);
          assert.equal(html.includes('<script src="/assets/share.js" defer>'), Boolean(blog.shareSummary), `${info.file}: share`);
          for (const script of html.match(/<script\b[^>]*\bsrc="(\/assets\/[^"]+)"/g) ?? []) {
            const src = /src="([^"]+)"/.exec(script)?.[1] ?? '';
            assert.ok(existsSync(join(outDir('preview', site.id), ...src.split('/').filter(Boolean))), `${info.file}: ${src} exists`);
          }
        }
      });
    }
  }
});
