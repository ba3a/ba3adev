import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const json = (path) => JSON.parse(read(path));
// Temporary: the commit of coffer 0.6.2, until its tag is pushed. Then go back to the range
// '#semver:>=0.5.0' (0.5.0 is the first release that knows cv.yaml; an older one ignores the file).
const range = 'git+https://github.com/ba3a/coffer.git#f4ac253da50f55647b61be4f1d34bc357fd86bdb';

test('package.json pins coffer to the commit of 0.6.2', () => {
  assert.equal(json('package.json').dependencies.coffer, range);
});

test('package-lock.json resolves coffer to the pinned commit', () => {
  const lock = json('package-lock.json');
  assert.equal(lock.packages[''].dependencies.coffer, range);
  const entry = lock.packages['node_modules/coffer'];
  assert.match(entry.version, /^(?:0\.(?:[5-9]|\d{2,})\.\d+|[1-9]\d*\.\d+\.\d+)$/);
  assert.match(entry.resolved, /ba3a\/coffer\.git#[0-9a-f]{40}$/);
});

test('the installed engine is the locked version', () => {
  assert.equal(json('node_modules/coffer/package.json').version, json('package-lock.json').packages['node_modules/coffer'].version);
});

test('the engine stylesheet registers --coffer-measure as a <length> set on :root', () => {
  const css = read('node_modules/coffer/theme/assets/coffer.css');
  const property = css.match(/@property\s+--coffer-measure\s*\{([^}]*)\}/);
  assert.ok(property, '@property --coffer-measure is registered');
  assert.match(property[1], /syntax:\s*"<length>"/);
  const rootRule = [...css.matchAll(/(^|\})\s*:root\s*\{([^}]*)\}/g)].map((m) => m[2]);
  assert.ok(rootRule.some((body) => /--coffer-measure:\s*68ch\s*;/.test(body)), ':root sets --coffer-measure');
});
