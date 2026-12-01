// Tests of the landing markup checks (scripts/site-test/lib/landing-markup.mjs), which
// `npm run check:real` applies to the real project pages and fetched landing files.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { hasSectionMarker, landingStyle, sourceHasSectionMarker } from '../site-test/lib/landing-markup.mjs';

test('a marker element left in the markup is found', () => {
  for (const html of [
    '<p>Text</p>\n<div class="section-marker" id="hero"></div>',
    '<div id="Hero" class="section-marker"></div>',
    '<div class="wide section-marker"></div>',
    '<span class=\'section-marker\'></span>',
  ]) assert.equal(hasSectionMarker(html), true, html);
});

test('text that only names the marker is no leftover marker', () => {
  for (const html of [
    '<p>Each section starts with a section-marker.</p>',
    '<code>section-marker</code>',
    '<code>&lt;div class="section-marker" id="hero"&gt;&lt;/div&gt;</code>',
    '<span>&#x3C;</span><span style="color:#fff">div class="section-marker"</span>',
    '<meta name="description" content="A section-marker, explained">',
    '<a href="#section-marker" class="section-markers">section-marker</a>',
    '<div class="section-marker-help"></div>',
  ]) assert.equal(hasSectionMarker(html), false, html);
});

test('the style of the landing wrapper is read, whatever the order of its attributes', () => {
  assert.equal(landingStyle('<div class="landing landing-x" style="--accent-light-accent:#111">'), '--accent-light-accent:#111');
  assert.equal(landingStyle('<div data-a="1" style="--accent-dark-accent:#eee" class="landing landing-x" id="y">'), '--accent-dark-accent:#eee');
  assert.equal(landingStyle('<div class="landing landing-x">'), '');
});

test('a page without the landing wrapper has no style to read', () => {
  assert.equal(landingStyle('<div class="landing-note" style="color:red"><p>class="landing x"</p></div>'), undefined);
});

test('a landing file with a marker of its own is laid out as a landing page', () => {
  assert.equal(sourceHasSectionMarker('# Page\r\n\r\n<div class="section-marker" id="hero"></div>\r\n'), true);
});

test('a landing file that only shows the marker in a code sample has none', () => {
  for (const text of [
    '# Page\n',
    'Start a section with `<div class="section-marker" id="name"></div>`.\n',
    '```html\n<div class="section-marker" id="name"></div>\n```\n',
    '~~~~\n~~~\n<div class="section-marker" id="name"></div>\n~~~~\n',
  ]) assert.equal(sourceHasSectionMarker(text), false, text);
});
