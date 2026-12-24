// Tests of scripts/make-placeholders.mjs: the pictures it writes are
// deterministic, self-contained, safe to publish and in step with the files
// committed in content/ba3a.dev/projects. The photos of the fixture site are
// committed, in step with the script, and carry camera and GPS data. The tests
// need no build and no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

import exifr from 'exifr';
import sharp from 'sharp';
import { inspectSvg } from 'coffer';

import * as placeholders from '../make-placeholders.mjs';
import {
  CARD_SIZE,
  FIXTURE_PHOTOS,
  KEY_ART_SIZE,
  LOGO_SIZE,
  orderExifValues,
  renderFixturePhotos,
  renderPlaceholders,
  writeFixturePhotos,
  writePlaceholders,
} from '../make-placeholders.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const projectsDir = join(root, 'content', 'ba3a.dev', 'projects');

const EXPECTED_FILES = [
  'faultory/card',
  'faultory/logo',
  'faultory/key-art',
].flatMap((name) => [`${name}.svg`, `${name}.png`]);

/** @type {Map<string, Buffer | string>} */
const generated = await renderPlaceholders();

/** @param {string} file */
function text(file) {
  const content = generated.get(file);
  assert.equal(typeof content, 'string', `${file} is text`);
  return /** @type {string} */ (content);
}

test('it makes a card, a wordmark and a key art for Faultory, as SVG and PNG, and nothing for the tools (their cards come from their repositories)', () => {
  assert.deepEqual([...generated.keys()].sort(), [...EXPECTED_FILES].sort());
  assert.ok([...generated.keys()].every((file) => file.startsWith('faultory/')), 'only Faultory has generated pictures');
  assert.ok(!generated.has('roto/card.png'), 'roto/card.png is fetched from the roto repository');
  assert.ok(!generated.has('roto/card.svg'), 'roto/card.svg is not needed');
  assert.ok(!('TOOL_CARDS' in placeholders), 'the generator has no tool cards');
});

test('running it twice gives byte-identical files', async () => {
  const again = await renderPlaceholders();
  assert.deepEqual([...again.keys()], [...generated.keys()]);
  for (const [file, content] of generated) {
    const other = again.get(file);
    assert.ok(Buffer.from(content).equals(Buffer.from(/** @type {Buffer | string} */ (other))), `${file} is identical`);
  }
});

test('writing is idempotent: the second run changes no file and leaves its modification time alone', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ba3a-placeholders-'));
  try {
    const first = await writePlaceholders({ projectsDir: directory });
    assert.equal(first.written.length, EXPECTED_FILES.length);
    assert.equal(first.unchanged.length, 0);

    const past = new Date('2020-01-01T00:00:00Z');
    for (const file of EXPECTED_FILES) utimesSync(join(directory, ...file.split('/')), past, past);
    const second = await writePlaceholders({ projectsDir: directory });
    assert.deepEqual(second.written, []);
    assert.equal(second.unchanged.length, EXPECTED_FILES.length);
    for (const file of EXPECTED_FILES) {
      assert.equal(statSync(join(directory, ...file.split('/'))).mtimeMs, past.getTime(), `${file} was not rewritten`);
      const bytes = generated.get(file);
      assert.ok(readFileSync(join(directory, ...file.split('/'))).equals(Buffer.from(/** @type {Buffer | string} */ (bytes))));
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('every SVG passes coffer\'s own SVG check and is self-contained', () => {
  for (const [file, content] of generated) {
    if (!file.endsWith('.svg')) continue;
    const svg = text(file);
    const report = inspectSvg(Buffer.from(svg, 'utf8'));
    assert.deepEqual(report.problems, [], `${file} has no problem`);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /);
    // Text is outlined: an SVG shown as an image cannot load a web font.
    assert.doesNotMatch(svg, /<text\b|font-family|@font-face|@import|<style|<script|<foreignObject|<image\b|<use\b/i, `${file} is made of shapes only`);
    // The only address in the file is the XML namespace.
    assert.deepEqual([...svg.matchAll(/https?:\/\/[^"'\s)]+/g)].map((match) => match[0]), ['http://www.w3.org/2000/svg']);
    assert.match(svg, /<title>[^<]+<\/title>/, `${file} has a title`);
    assert.ok(typeof content === 'string' && Buffer.byteLength(content) < 20 * 1024, `${file} is small`);
  }
});

test('each PNG is the picture of its SVG, at the declared size', async () => {
  /** @type {Record<string, { width: number, height: number }>} */
  const sizes = {
    'card.png': CARD_SIZE,
    'logo.png': LOGO_SIZE,
    'key-art.png': KEY_ART_SIZE,
  };
  for (const [file, content] of generated) {
    if (!file.endsWith('.png')) continue;
    const expected = sizes[file.split('/')[1]];
    const meta = await sharp(/** @type {Buffer} */ (content)).metadata();
    assert.equal(meta.format, 'png');
    assert.deepEqual({ width: meta.width, height: meta.height }, expected, file);
    assert.equal(meta.hasAlpha, true, `${file} is RGBA`);
  }
  // The wordmark is transparent around the sticker; the cards and the key art are opaque.
  const { data, info } = await sharp(/** @type {Buffer} */ (generated.get('faultory/logo.png'))).raw().toBuffer({ resolveWithObject: true });
  assert.equal(data[3], 0, 'the corner of the wordmark is transparent');
  const centre = (Math.floor(info.height / 2) * info.width + 200) * info.channels;
  assert.equal(data[centre + 3], 255, 'the sticker is opaque');
  const card = await sharp(/** @type {Buffer} */ (generated.get('faultory/card.png'))).raw().toBuffer({ resolveWithObject: true });
  assert.equal(card.data[3], 255, 'a card is opaque');
});

test('the Faultory pictures use the accent colour of its declaration', () => {
  const declaration = readFileSync(join(projectsDir, 'faultory', 'project.yaml'), 'utf8');
  const accent = /^accent:\s*"?(#[0-9a-fA-F]{6})"?/m.exec(declaration)?.[1];
  assert.ok(accent, 'project.yaml sets an accent');
  for (const file of ['faultory/card.svg', 'faultory/logo.svg', 'faultory/key-art.svg']) {
    assert.ok(text(file).includes(`fill="${accent.toLowerCase()}"`), `${file} uses the accent`);
  }
});

test('the committed files are what the script writes (SVG byte for byte, PNG by size and picture)', async () => {
  for (const file of EXPECTED_FILES) {
    const path = join(projectsDir, ...file.split('/'));
    assert.ok(existsSync(path), `${file} is committed; run "node scripts/make-placeholders.mjs"`);
    const committed = readFileSync(path);
    if (file.endsWith('.svg')) {
      assert.equal(committed.toString('utf8'), text(file), `${file} is up to date; run "node scripts/make-placeholders.mjs"`);
    } else {
      // Rendering can differ in the last bit between platforms, so compare what a reader sees.
      const [left, right] = await Promise.all(
        [committed, /** @type {Buffer} */ (generated.get(file))].map((bytes) => sharp(bytes).raw().toBuffer({ resolveWithObject: true })),
      );
      assert.deepEqual([left.info.width, left.info.height], [right.info.width, right.info.height], file);
      let different = 0;
      for (let at = 0; at < left.data.length; at += 1) if (Math.abs(left.data[at] - right.data[at]) > 2) different += 1;
      assert.ok(different / left.data.length < 0.001, `${file} shows the same picture`);
    }
  }
});

const FIXTURE_CONTENT = 'scripts/site-test/fixtures/site/content';

test('the fixture photos are one captioned photo and three carousel photos in a post folder of each fixture site', () => {
  /** @type {Map<string, string[]>} */
  const folders = new Map();
  for (const { path } of FIXTURE_PHOTOS) {
    const folder = posix.dirname(path);
    folders.set(folder, [...(folders.get(folder) ?? []), posix.basename(path)]);
  }
  assert.deepEqual(Object.fromEntries(folders), {
    [`${FIXTURE_CONTENT}/ba3a.dev/devlog/photo-walk`]: ['view.jpg', 'walk-1.jpg', 'walk-2.jpg', 'walk-3.jpg'],
    [`${FIXTURE_CONTENT}/my.ba3a.dev/polka`]: ['shelf.jpg', 'joint-1.jpg', 'joint-2.jpg', 'joint-3.jpg'],
  });
});

test('each committed fixture photo exists, is not ignored by git and carries camera and GPS tags', async () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_')));
  for (const { path } of FIXTURE_PHOTOS) {
    const file = join(root, ...path.split('/'));
    assert.ok(existsSync(file), `${path} is committed; run "node scripts/make-placeholders.mjs --fixture-photos"`);
    // Status 1 means "not ignored"; any other status than 0 and 1 is a failure of git itself.
    const ignored = spawnSync('git', ['check-ignore', '-q', '--no-index', '--', path], { cwd: root, env, encoding: 'utf8' });
    assert.equal(ignored.status, 1, `git must not ignore ${path} ${ignored.stderr}`);

    const bytes = readFileSync(file);
    const tags = await exifr.parse(bytes, { gps: true, tiff: true, ifd0: true, exif: true });
    assert.equal(tags?.Make, 'Placeholder Camera Co.', `${path}: make`);
    assert.equal(tags.Model, 'Made-up 1', `${path}: model`);
    // The devlog is at Point Nemo, the woodworking blog in the middle of the North Atlantic.
    const [latitude, longitude] = path.includes('/ba3a.dev/') ? [-48.8767, -123.3933] : [30, -40];
    assert.ok(Math.abs(tags.latitude - latitude) < 0.05, `${path}: latitude ${tags.latitude}`);
    assert.ok(Math.abs(tags.longitude - longitude) < 0.05, `${path}: longitude ${tags.longitude}`);
  }
});

test('the committed fixture photos are what the script writes, byte for byte', async () => {
  const photos = await renderFixturePhotos();
  assert.deepEqual([...photos.keys()], FIXTURE_PHOTOS.map(({ path }) => path));
  for (const [path, bytes] of photos) {
    assert.ok(readFileSync(join(root, ...path.split('/'))).equals(bytes), `${path} is up to date; run "node scripts/make-placeholders.mjs --fixture-photos"`);
  }
});

test('the EXIF values of a photo are put in one order, whatever order the image library wrote', async () => {
  const [photo] = (await renderFixturePhotos()).values();
  // The camera's Make (tag 0x010f, 23 bytes) and Model (0x0110, 10 bytes) are the first two values.
  const shuffled = Buffer.from(photo);
  const tiff = shuffled.subarray(12);
  const [make, model] = [tiff.readUInt32LE(10 + 8), tiff.readUInt32LE(22 + 8)];
  assert.equal(model, make + 24);
  const [makeBytes, modelBytes] = [Buffer.from(tiff.subarray(make, make + 24)), Buffer.from(tiff.subarray(model, model + 10))];
  modelBytes.copy(tiff, make);
  makeBytes.copy(tiff, make + 10);
  tiff.writeUInt32LE(make + 10, 10 + 8);
  tiff.writeUInt32LE(make, 22 + 8);
  assert.ok(!shuffled.equals(photo));
  assert.equal((await exifr.parse(shuffled)).Make, 'Placeholder Camera Co.');
  assert.ok(orderExifValues(shuffled).equals(photo));
  assert.ok(orderExifValues(photo).equals(photo), 'a photo in order stays as it is');
});

test('writing the fixture photos is idempotent, and replaces a file that differs', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ba3a-fixture-photos-'));
  try {
    const paths = FIXTURE_PHOTOS.map(({ path }) => path);
    assert.deepEqual(await writeFixturePhotos({ root: directory }), { written: paths, unchanged: [] });

    const past = new Date('2020-01-01T00:00:00Z');
    for (const path of paths) utimesSync(join(directory, ...path.split('/')), past, past);
    assert.deepEqual(await writeFixturePhotos({ root: directory }), { written: [], unchanged: paths });
    for (const path of paths) assert.equal(statSync(join(directory, ...path.split('/'))).mtimeMs, past.getTime(), `${path} was not rewritten`);

    writeFileSync(join(directory, ...paths[0].split('/')), 'stale');
    assert.deepEqual((await writeFixturePhotos({ root: directory })).written, [paths[0]]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the script reads only the pinned font packages and the theme font, and has no clock or random numbers', () => {
  const source = readFileSync(join(root, 'scripts', 'make-placeholders.mjs'), 'utf8');
  assert.doesNotMatch(source, /Date\.now|new Date|Math\.random|performance\.now|fetch\(|https?:\/\/(?!www\.w3\.org)/);
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  for (const name of ['@fontsource/handjet', 'opentype.js']) {
    assert.match(manifest.devDependencies?.[name] ?? '', /^\d+\.\d+\.\d+$/, `${name} is a devDependency pinned to an exact version`);
  }
});
