// The browser of the layout tests. Without a Chromium-based browser the tests fail with a message
// that names CHROME_PATH and the places that were searched; they never skip.
import { existsSync } from 'node:fs';

import { browserCandidates, pickBrowser } from '../../lib/geometry.mjs';

/**
 * @param {{ platform?: string, env?: Record<string, string | undefined>, exists?: (path: string) => boolean }} [options]
 * @returns {string} Path of a Chromium-based browser.
 * @throws {Error} When CHROME_PATH names a missing file or no browser is installed.
 */
export function findBrowser({ platform = process.platform, env = process.env, exists = existsSync } = {}) {
  /** @type {string | null} */
  let path;
  try {
    path = pickBrowser({ platform, env, exists });
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}. Set CHROME_PATH to a Chrome, Edge or Chromium executable, or unset it to search the usual places.`);
  }
  if (path) return path;
  const searched = browserCandidates({ platform, env }).map((candidate) => `  ${candidate}`).join('\n');
  throw new Error(`No Chromium-based browser found. Set CHROME_PATH to a Chrome, Edge or Chromium executable. Searched:\n${searched}`);
}
