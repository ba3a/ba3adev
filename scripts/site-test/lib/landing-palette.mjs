// The accent palette of a landing page, as the browser resolves it: the front
// matter of the landing file gives --accent-light-<key> and --accent-dark-<key>
// on the wrapper (themes/ba3a/templates/partials/landing-accent.njk), and
// themes/ba3a/assets/landing.css picks the pair of the scheme with the palette
// it keeps as the fallback. The contrast tests of the landing pages use this to
// check the colours the page really shows, from the file that was fetched.
import { readFileSync } from 'node:fs';

import { parse as parseYaml } from 'yaml';

import { contrastRatio, readRules } from './wcag.mjs';

/**
 * The pairs of the palette that must reach WCAG AA: text, background, use, minimum ratio.
 *
 * @type {ReadonlyArray<readonly [string, string, string, number]>}
 */
export const PALETTE_PAIRS = [
  ['--fg', '--bg', 'body text', 4.5],
  ['--fg', '--bg-alt', 'body text on the alternating background', 4.5],
  ['--fg', '--accent-soft', 'text in the callout and the You bubbles', 4.5],
  ['--muted', '--bg', 'secondary text', 4.5],
  ['--muted', '--bg-alt', 'secondary text on the alternating background', 4.5],
  ['--accent-text', '--bg', 'accent text (links, eyebrows)', 4.5],
  ['--accent-text', '--bg-alt', 'accent text on the alternating background', 4.5],
  ['--on-accent', '--accent', 'text on the primary button', 4.5],
  ['--accent', '--bg', 'large accent text (the headline, the numbers)', 3],
  ['--accent', '--bg-alt', 'large accent text on the alternating background', 3],
  ['--term-fg', '--term-bg', 'terminal text', 4.5],
  ['--term-muted', '--term-bg', 'terminal comments', 4.5],
  ['--term-ok', '--term-bg', 'terminal success', 4.5],
  ['--term-warn', '--term-bg', 'terminal hashes', 4.5],
  ['--term-accent', '--term-bg', 'terminal prompts and commands', 4.5],
];

/**
 * @param {string} path A landing file.
 * @returns {Record<string, any>} Its front matter; empty when it has none.
 */
export function readFrontMatter(path) {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*$/m.exec(readFileSync(path, 'utf8'));
  // The front matter starts the file: a later "---" line is a rule of the text.
  return match && match.index === 0 ? (parseYaml(match[1]) ?? {}) : {};
}

/**
 * @param {string} style The `style` of the .landing wrapper of a built page.
 * @returns {{ light: Record<string, string>, dark: Record<string, string> }} The accent it declares, shaped as in the front matter.
 */
export function accentOfStyle(style) {
  /** @type {{ light: Record<string, string>, dark: Record<string, string> }} */
  const accent = { light: {}, dark: {} };
  for (const [, scheme, key, value] of style.matchAll(/--accent-(light|dark)-([a-z-]+)\s*:\s*([^;]+)/g)) {
    accent[/** @type {'light' | 'dark'} */ (scheme)][key] = value.trim();
  }
  return accent;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * @param {Record<string, string>} declarations The custom properties of a palette rule of landing.css.
 * @param {Record<string, any> | undefined} accent `accent` of the front matter, or nothing.
 * @param {'light' | 'dark'} scheme
 * @returns {Record<string, string>} The same, with every `var(--accent-<scheme>-<key>, fallback)` replaced by the
 *   value of the front matter when it is a hex colour, and by the fallback otherwise.
 */
export function resolveAccent(declarations, accent, scheme) {
  const given = accent && typeof accent === 'object' && accent[scheme] && typeof accent[scheme] === 'object' ? accent[scheme] : {};
  return Object.fromEntries(Object.entries(declarations).map(([name, value]) => [
    name,
    value.replace(/^var\(--accent-(light|dark)-([a-z-]+),\s*([^)]+)\)$/, (_all, wanted, key, fallback) => {
      if (wanted !== scheme) throw new Error(`${name} reads the ${wanted} palette in the ${scheme} scheme`);
      return typeof given[key] === 'string' && HEX.test(given[key]) ? given[key] : fallback;
    }),
  ]));
}

/**
 * @param {string} css The text of landing.css.
 * @param {Record<string, any> | undefined} accent `accent` of the front matter, or nothing.
 * @returns {{ light: Record<string, string>, dark: Record<string, string>, darkMedia: Record<string, string> }} The
 *   palette of the light scheme, of the dark switch and of the dark system preference.
 */
export function paletteSchemes(css, accent) {
  const rules = readRules(css);
  /** @param {string | null} media @param {string} selector */
  const tokens = (media, selector) => {
    // The selector may have another rule for the frame; the palette is the one that declares --bg.
    const found = rules.filter((rule) => rule.media === media && rule.selector === selector && '--bg' in rule.declarations);
    if (found.length !== 1) throw new Error(`expected one palette rule "${selector}"${media ? ` in @media ${media}` : ''}, found ${found.length}`);
    return found[0].declarations;
  };
  const base = tokens(null, '.landing');
  return {
    light: resolveAccent(base, accent, 'light'),
    dark: resolveAccent({ ...base, ...tokens(null, ':root[data-theme="dark"] .landing') }, accent, 'dark'),
    darkMedia: resolveAccent({ ...base, ...tokens('(prefers-color-scheme: dark)', ':root:not([data-theme="light"]) .landing') }, accent, 'dark'),
  };
}

/**
 * @param {Record<string, string>} tokens The palette of one scheme.
 * @returns {string[]} One message for each pair of {@link PALETTE_PAIRS} that is below its minimum.
 */
export function contrastFailures(tokens) {
  return PALETTE_PAIRS.flatMap(([text, background, use, minimum]) => {
    const missing = [text, background].find((name) => tokens[name] === undefined);
    if (missing) return [`${use}: ${missing} is missing`];
    const ratio = contrastRatio(tokens[text], tokens[background]);
    return ratio >= minimum ? [] : [`${use}: ${tokens[text]} on ${tokens[background]} is ${ratio.toFixed(2)}:1, wanted ${minimum}`];
  });
}
