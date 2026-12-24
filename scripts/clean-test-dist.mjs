// Removes the output of the previous `npm run build:fixture` or `check:real`, so
// that a stale file can never hide a problem in the next build. The paths are
// fixed. One optional argument picks what to remove: `fixture` (the fixture
// site, for `build:fixture`), `real` (the real sites, for `check:real`) or `all`
// (the default). On Windows an indexer or antivirus can
// hold a file for a moment, so a failed removal is retried.
//
// The stored results of the reference generators (`.cache/reference`) and the
// clones of the docs sources (`.cache/repos`) are kept. coffer keys a stored
// reference by the commit of the docs source, the configuration of the command
// and the contents of the scripts the command names through `{site}`, so an edit
// to a generator or to an init script in this repository is picked up without
// removing anything. Keeping them matters: the API reference of roto-core is a
// Gradle build that takes minutes.
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const targets = { fixture: ['../.cache/test-fixture-dist'], real: ['../.cache/test-dist'] };
targets.all = [...targets.real, ...targets.fixture];
const mode = process.argv[2] ?? 'all';
if (!targets[mode] || process.argv.length > 3) {
  console.error('usage: clean-test-dist.mjs [fixture|real|all]');
  process.exit(2);
}

for (const path of targets[mode]) {
  rmSync(fileURLToPath(new URL(path, import.meta.url)), {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
