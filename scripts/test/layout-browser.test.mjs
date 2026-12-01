import { test } from 'node:test';
import assert from 'node:assert/strict';

import { findBrowser } from '../layout-test/lib/browser.mjs';

test('findBrowser returns CHROME_PATH when the file exists', () => {
  assert.equal(findBrowser({ platform: 'linux', env: { CHROME_PATH: '/x/chrome' }, exists: (path) => path === '/x/chrome' }), '/x/chrome');
});

test('findBrowser fails with a message that names CHROME_PATH when the file is missing', () => {
  assert.throws(
    () => findBrowser({ platform: 'linux', env: { CHROME_PATH: '/x/missing' }, exists: () => false }),
    (error) => error instanceof Error && error.message.includes('CHROME_PATH') && error.message.includes('/x/missing'),
  );
});

test('findBrowser fails with CHROME_PATH and the searched paths when no browser is found', () => {
  assert.throws(
    () => findBrowser({ platform: 'linux', env: {}, exists: () => false }),
    (error) => error instanceof Error && error.message.includes('CHROME_PATH') && error.message.includes('/usr/bin/chromium'),
  );
});

test('findBrowser takes the first browser of the usual places', () => {
  assert.equal(findBrowser({ platform: 'linux', env: {}, exists: (path) => path === '/usr/bin/chromium' }), '/usr/bin/chromium');
});
