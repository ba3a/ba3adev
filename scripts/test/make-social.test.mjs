// Tests of scripts/make-social.mjs: the social preview pictures of both sites
// are 1200 x 630, deterministic, self-contained, readable, in step with the files
// committed in themes/*/assets/brand, and named as `defaultImage` in coffer.yaml.
// They need no build and no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';
import { inspectSvg } from 'coffer';
import { parse as parseYaml } from 'yaml';

import { contrastRatio } from '../site-test/lib/wcag.mjs';
import { HEIGHT, SITES, WIDTH, build, fit, main, render, wrap } from '../make-social.mjs';
import opentype from 'opentype.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const files = await build();

/** @param {string} theme @param {string} extension */
const fileOf = (theme, extension) => join('themes', theme, 'assets', 'brand', `social.${extension}`);

test('there is one SVG and one PNG for each site, in the brand folder of its theme', () => {
  assert.deepEqual(
    [...files.keys()].sort(),
    SITES.flatMap((site) => [fileOf(site.theme, 'png'), fileOf(site.theme, 'svg')]).sort(),
  );
});

test('every PNG is 1200 x 630, the size of a link preview, and small', async () => {
  assert.deepEqual([WIDTH, HEIGHT], [1200, 630]);
  for (const site of SITES) {
    const png = /** @type {Buffer} */ (files.get(fileOf(site.theme, 'png')));
    const meta = await sharp(png).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ['png', 1200, 630], site.id);
    assert.ok(png.length < 150 * 1024, `${site.id}: ${png.length} bytes`);
  }
});

test('every SVG passes coffer\'s own SVG check and is self-contained: text is outlines', () => {
  for (const site of SITES) {
    const svg = /** @type {string} */ (files.get(fileOf(site.theme, 'svg')));
    assert.deepEqual(inspectSvg(Buffer.from(svg, 'utf8')).problems, [], `${site.id} has no problem`);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /);
    assert.doesNotMatch(svg, /<text\b|font-family|@font-face|@import|<script|<foreignObject|<image\b|<use\b/i, `${site.id} is made of shapes only`);
    assert.deepEqual([...svg.matchAll(/https?:\/\/[^"'\s)]+/g)].map((match) => match[0]), ['http://www.w3.org/2000/svg']);
    assert.ok(svg.includes(`<title>${site.domain}</title>`));
  }
});

test('the pictures say what the author asked for', () => {
  const byId = Object.fromEntries(SITES.map((site) => [site.id, site]));
  assert.equal(byId['ba3a.dev'].tagline, 'Senior Developer');
  assert.equal(byId['my.ba3a.dev'].tagline, 'Я Вася, я делаю всякие штуки');
  assert.equal(byId['ba3a.dev'].name, 'Vasily Petrov');
});

test('the text has enough contrast on the background, and the logo of the site is in the picture', () => {
  for (const site of SITES) {
    assert.ok(contrastRatio(site.ink, site.background) >= 4.5, `${site.id}: the name`);
    assert.ok(contrastRatio(site.taglineColor, site.background) >= 4.5, `${site.id}: the tagline`);
    assert.ok(contrastRatio(site.muted, site.background) >= 4.5, `${site.id}: the domain`);
    const logo = readFileSync(join(root, 'themes', site.theme, 'assets', 'brand', site.logo), 'utf8');
    const path = /<path[^>]* d="([^"]+)"/.exec(logo)?.[1];
    assert.ok(path && render(site).includes(path), `${site.id}: the picture holds the path of ${site.logo}`);
  }
});

test('text is wrapped in even lines that fit, and a name shrinks to fit', () => {
  const font = opentype.parse(readFileSync(join(root, SITES[1].font)).buffer.slice(0));
  const text = 'Я Вася, я делаю всякие штуки';
  const lines = wrap(font, text, 44, 580);
  assert.equal(lines.join(' '), text);
  assert.equal(lines.length, 2);
  for (const line of lines) assert.ok(font.getAdvanceWidth(line, 44) <= 580);
  assert.notEqual(lines[1], 'штуки', 'no lone last word');
  assert.equal(fit(font, 'Василий Петров', 70, 10000), 70);
  assert.ok(font.getAdvanceWidth('Василий Петров', fit(font, 'Василий Петров', 70, 400)) <= 400);
});

test('running the script again writes nothing, and the committed files are the generated ones (SVG byte for byte)', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'social-'));
  try {
    assert.equal((await main(directory)).length, files.size);
    assert.deepEqual(await main(directory), [], 'the second run changes nothing');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  for (const [file, content] of files) {
    const path = join(root, file);
    assert.ok(existsSync(path), `${file} is committed`);
    if (typeof content === 'string') assert.equal(readFileSync(path, 'utf8'), content, `${file} is up to date (run node scripts/make-social.mjs)`);
  }
});

test('coffer.yaml names the picture of each site as its default image, and the file is in the theme', () => {
  const config = parseYaml(readFileSync(join(root, 'coffer.yaml'), 'utf8'));
  for (const site of SITES) {
    const entry = config.sites.find((candidate) => candidate.id === site.id);
    assert.equal(entry.defaultImage, '/assets/brand/social.png', `${site.id} sets defaultImage`);
    assert.ok(existsSync(join(root, entry.theme, 'assets', 'brand', 'social.png')), `${site.id}: the file is in its theme`);
  }
});
