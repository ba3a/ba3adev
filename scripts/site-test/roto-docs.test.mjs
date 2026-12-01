// Assertions about the Dokka init script of build-support/dokka/ (read as text) and about the
// documentation of the fixture project Pixelmill at /made/pixelmill/docs/: guides that name
// reference types, the Dokka reference from the stand-in Gradle program, the link back to the
// site, and the report of undocumented declarations.
//
// `npm run test:sites` builds the fixture site (scripts/site-test/fixtures/site) into
// `.cache/test-fixture-dist` and runs `coffer check` on it before these tests start. The docs of
// the project come from the folder scripts/site-test/fixtures/roto-mini/repo, so the build uses no
// network, no clone and no Gradle. The real roto repository is tested by
// scripts/site-test/real/ (`npm run check:real`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse as parseYaml } from 'yaml';
import { SymbolIndex, parseDokkaPages } from '../../node_modules/coffer/src/docs/symbols.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtureSite = join(root, 'scripts', 'site-test', 'fixtures', 'site');
const dist = join(root, '.cache', 'test-fixture-dist', 'production', 'ba3a.dev');
const docsUrl = '/made/pixelmill/docs/';
const referenceUrl = `${docsUrl}reference/`;
const initScript = join(root, 'build-support', 'dokka', 'dokka-init.gradle.kts');

/** @param {string} file Path relative to the output of the site. @returns {string} */
const page = (file) => {
  assert.ok(existsSync(join(dist, file)), `${file} exists (run "npm run test:sites")`);
  return readFileSync(join(dist, file), 'utf8');
};

/** @param {string} url A site address. @returns {string} The file of the page in the output. */
const fileOf = (url) => join(dist, ...url.split('/').filter(Boolean), 'index.html');

/** @param {string} html @returns {string[]} The values of the `href` attributes. */
const hrefs = (html) => [...html.matchAll(/\shref="([^"]*)"/g)].map((match) => match[1]);

/** @param {string} href A site link. @returns {string} The file it leads to. */
const fileOfHref = (href) => join(dist, ...href.split('#')[0].split('/').filter(Boolean));

const declaration = parseYaml(readFileSync(join(fixtureSite, 'content', 'ba3a.dev', 'projects', 'pixelmill', 'project.yaml'), 'utf8'));
const siteTitle = parseYaml(readFileSync(join(fixtureSite, 'coffer.yaml'), 'utf8')).sites[0].title;

test('the init script puts a pinned Dokka 2 plugin on the build, for roto-core only, and does not touch the sources of roto', () => {
  const script = readFileSync(initScript, 'utf8');
  assert.match(script, /classpath\("org\.jetbrains\.dokka:dokka-gradle-plugin:2\.\d+\.\d+"\)/, 'the plugin version is pinned');
  assert.match(script, /val referencedProject = ":roto-core"/);
  assert.match(script, /if \(path != referencedProject\) return@allprojects/, 'every other project is left alone');
  assert.match(script, /"getReportUndocumented", true/);
  assert.match(script, /"getSuppressInheritedMembers", true/);
  assert.doesNotMatch(script, /writeText|File\(|copy|delete/, 'it changes no file');
});

// --- the fixture build ----------------------------------------------------------------------

const manifest = JSON.parse(page('.coffer-manifest.json'));
const project = manifest.projects.find((/** @type {{ slug: string }} */ candidate) => candidate.slug === 'pixelmill');

test('the guides of the fixture project are pages, in the configured order', () => {
  assert.ok(project?.docs, 'the manifest has the docs of the project');
  assert.ok(existsSync(fileOf(docsUrl)), 'the docs index exists');
  const guides = project.docs.pages.filter((/** @type {{ source: string | null }} */ entry) => entry.source).map((/** @type {{ source: string }} */ entry) => entry.source);
  assert.deepEqual(guides, declaration.docs.guides[0].order.map((/** @type {string} */ name) => `docs/${name}`));
  for (const entry of project.docs.pages) assert.ok(existsSync(join(dist, entry.file)), `${entry.url} was written`);
});

test('a guide that mentions a reference type in inline code links to its reference page', () => {
  const overview = page('made/pixelmill/docs/overview/index.html').replaceAll(' ', ' ');
  const base = `${referenceUrl}roto-core/com.roto.core.palette`;
  // Inline code with a simple name and with a qualified name.
  assert.match(overview, new RegExp(`<a href="${base}/-project-palette/index\\.html"><code>ProjectPalette</code></a>`));
  assert.match(overview, new RegExp(`<a href="${base}/-ramp-set/index\\.html"><code>RampSet</code></a>`));
  assert.match(overview, new RegExp(`<a href="${base}/-ramp-set/index\\.html"><code>com\\.roto\\.core\\.palette\\.RampSet</code></a>`));
  // Explicit links.
  assert.match(overview, new RegExp(`<a href="${base}/-ramp-set/index\\.html">the ramp set</a>`));
  assert.match(overview, new RegExp(`<a href="${base}/-project-palette/-companion/load\\.html">the palette loader</a>`));
  // A name the reference does not have, and a code block, stay as they are.
  assert.match(overview, /<code>Nothing<\/code>/);
  assert.doesNotMatch(overview, /<a [^>]*><code>Nothing<\/code>/);
  assert.doesNotMatch(overview, /<a [^>]*>[^<]*ProjectPalette\.load/);
  // The links lead to pages of the published reference.
  const links = hrefs(overview).filter((value) => value.startsWith(referenceUrl));
  assert.ok(links.length >= 5);
  for (const href of links) assert.ok(existsSync(fileOfHref(href)), `${href} exists`);
  // Links between the guides are site links.
  assert.ok(hrefs(overview).includes(`${docsUrl}pipeline/`));
  assert.ok(hrefs(page('made/pixelmill/index.html')).includes(docsUrl), 'the project page links to the docs');
});

test('the symbol index finds the types of the reference by simple and qualified name', () => {
  const records = JSON.parse(page('made/pixelmill/docs/reference/scripts/pages.json'));
  const symbols = new SymbolIndex(parseDokkaPages(JSON.stringify(records), referenceUrl));
  for (const name of ['ProjectPalette', 'RampSet', 'com.roto.core.palette.RampSet']) {
    assert.ok('url' in (symbols.lookup(name) ?? {}), `${name} is found`);
  }
  assert.equal(symbols.lookup('Nothing'), null);
});

test('the reference of the fixture is published with a link back to the site', () => {
  assert.ok(existsSync(fileOf(referenceUrl)), 'the reference has an index page');
  assert.equal(project.docs.reference.url, referenceUrl);
  assert.equal(project.docs.reference.format, declaration.docs.reference.format);
  assert.equal(project.docs.reference.title, declaration.docs.reference.title);
  const html = page('made/pixelmill/docs/reference/index.html');
  assert.match(html, /<title>roto-core<\/title>/, 'it is the Dokka page');
  assert.match(html, new RegExp(`<div class="coffer-reference-bar"[^>]*><a href="/made/pixelmill/"[^>]*>&#8592; back to Pixelmill on ${siteTitle}</a></div>`));
  assert.doesNotMatch(html, /\/assets\/ba3a/, 'the reference keeps the look of Dokka');
});

test('public declarations without KDoc appear in the report, and the build passed', () => {
  const report = JSON.parse(readFileSync(join(fixtureSite, '.coffer', 'report.json'), 'utf8'));
  assert.deepEqual(report.errors, []);
  const names = ['com.roto.core/topLevelFun/#/', 'com.roto.core/Undoc/', 'com.roto.core/Undoc/foo/#kotlin.Int/'];
  assert.match(declaration.docs.reference.undocumented.pattern, /Undocumented/);
  assert.deepEqual(
    report.warnings.map((/** @type {{ message: string }} */ warning) => warning.message),
    names.map((name) => `content/ba3a.dev/projects/pixelmill/project.yaml: docs.reference: "${name}" has no documentation`),
  );
  assert.deepEqual(project.docs.reference.undocumented, names);
});
