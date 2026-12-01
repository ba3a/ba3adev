// Tests of the contrast check of the landing palette (scripts/site-test/lib/landing-palette.mjs),
// which `npm run check:real` applies to every accent of a fetched landing file. They read the
// stylesheet of the theme and use made-up accents and files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { accentOfStyle, contrastFailures, paletteSchemes, readFrontMatter } from '../site-test/lib/landing-palette.mjs';

const css = readFileSync(fileURLToPath(new URL('../../themes/ba3a/assets/landing.css', import.meta.url)), 'utf8');

/** @param {Record<string, any>} [accent] @returns {Record<string, string[]>} The failures of every scheme. */
const failuresOf = (accent) => Object.fromEntries(Object.entries(paletteSchemes(css, accent)).map(([scheme, tokens]) => [scheme, contrastFailures(tokens)]));

const NONE = { light: [], dark: [], darkMedia: [] };

test('the default palette passes in the light scheme and in both dark schemes', () => {
  assert.deepEqual(failuresOf(undefined), NONE);
});

test('a low-contrast accent fails in the scheme that declares it, and only there', () => {
  const light = failuresOf({ light: { 'accent-text': '#f0f0f0' } });
  assert.ok(light.light.some((failure) => /accent text .*#f0f0f0/.test(failure)), light.light.join('\n'));
  assert.deepEqual([light.dark, light.darkMedia], [[], []]);

  const dark = failuresOf({ dark: { 'term-accent': '#101010' } });
  assert.deepEqual(dark.light, []);
  for (const scheme of ['dark', 'darkMedia']) assert.ok(dark[scheme].some((failure) => /terminal prompts.*#101010/.test(failure)), scheme);
});

test('a value that is no hex colour is not used by the page, so the default is checked', () => {
  assert.deepEqual(failuresOf({ light: { accent: 'yellow' }, dark: 'none' }), NONE);
});

test('a token that the palette lacks is a failure', () => {
  const { light } = paletteSchemes(css, undefined);
  delete light['--on-accent'];
  assert.ok(contrastFailures(light).some((failure) => failure.includes('--on-accent is missing')));
});

test('the accent is read back from the style of the wrapper', () => {
  assert.deepEqual(accentOfStyle('--accent-light-accent-text:#111111;--accent-dark-accent:#eee'), {
    light: { 'accent-text': '#111111' },
    dark: { accent: '#eee' },
  });
  assert.deepEqual(accentOfStyle(''), { light: {}, dark: {} });
});

test('the front matter of a landing file is read, and a file without one declares nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'landing-palette-'));
  try {
    const file = join(dir, 'landing.md');
    writeFileSync(file, '\uFEFF---\r\naccent:\r\n  light: { accent: "#123456" }\r\n---\r\n# Page\r\n');
    assert.deepEqual(readFrontMatter(file), { accent: { light: { accent: '#123456' } } });
    for (const text of ['# Page\n\n---\n\nText\n', '---\n---\n# Page\n']) {
      writeFileSync(file, text);
      assert.deepEqual(readFrontMatter(file), {});
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
