// The CV of ba3a.dev, on the fixture site. It fails with an engine that does not
// know cv.yaml, which would otherwise ignore the file and publish no profile.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ensureFixtureBuild } from '../lib/fixture-build.mjs';

const dist = join(await ensureFixtureBuild(), 'production', 'ba3a.dev');
const read = (file) => readFileSync(join(dist, file));

test('ba3a.dev: the home page shows the profile, one h1 and the Person data', () => {
  const home = read('index.html').toString();
  assert.match(home, /<h1 class="profile-name">Ada Example<\/h1>/);
  assert.equal(home.match(/<h1[\s>]/g)?.length, 1);
  const person = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(home)[1]);
  assert.equal(person['@type'], 'Person');
});

test('ba3a.dev: the CV page links both downloads, and they are files of their types', () => {
  const page = read('cv/index.html').toString();
  for (const [file, signature] of [['cv/ada-example-cv.pdf', '%PDF-'], ['cv/ada-example-cv.docx', 'PK']]) {
    assert.ok(page.includes(`href="/${file}"`), file);
    assert.equal(read(file).subarray(0, signature.length).toString(), signature);
  }
});
