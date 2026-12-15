// Generates the social preview pictures of both sites: 1200 x 630 PNGs (and
// the SVGs they are drawn from) with a big logo, the author's name and a short
// line about him.
//
//   node scripts/make-social.mjs
//
// Written files, in the brand folder of each theme:
//
//   themes/ba3a/assets/brand/social.{svg,png}  slate, teal B, "Senior Developer"
//   themes/my/assets/brand/social.{svg,png}    paper, Վ on its tile, the tagline
//
// coffer.yaml names the PNGs as `defaultImage`, so the home page, the 404 page
// and every page without a card of its own show them when a link is shared.
//
// The logo is read from `logo.svg` or `logo-dark.svg` of the same folder, so it
// is always the current mark. The text is converted to outlines with the card
// fonts of the themes (Manrope Bold, Literata Bold; both SIL OFL), because an
// SVG used as an image cannot load a font. The SVG files hold no text, no
// script and no external reference. The script is deterministic, and a file
// whose content has not changed is not touched.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import opentype from 'opentype.js';
import sharp from 'sharp';

export const WIDTH = 1200;
export const HEIGHT = 630;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} path @returns {import('opentype.js').Font} */
function loadFont(path) {
  const bytes = readFileSync(path);
  return opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

/** The pictures and their look. Colours are those of the themes' card colours. */
export const SITES = [
  {
    id: 'ba3a.dev',
    theme: 'ba3a',
    font: join('themes', 'ba3a', 'fonts', 'Manrope-Bold.ttf'),
    logo: 'logo-dark.svg',
    background: '#0C1320',
    frame: null,
    ink: '#F2F6FB',
    muted: '#A9B9CF',
    accent: '#4FC8DF',
    name: 'Vasily Petrov',
    tagline: 'Senior Developer',
    taglineColor: '#4FC8DF',
    domain: 'ba3a.dev',
    // The bare letter fills 55 % of the 512 box, so the box is drawn larger than the picture's height.
    logoBox: 520,
    logoX: 56,
    logoY: 55,
    nameSize: 84,
    taglineSize: 50,
  },
  {
    id: 'my.ba3a.dev',
    theme: 'my',
    font: join('themes', 'my', 'fonts', 'Literata-Bold.ttf'),
    logo: 'logo.svg',
    background: '#FBF6EC',
    frame: '#A4401E',
    ink: '#2A2018',
    muted: '#6A5846',
    accent: '#A4401E',
    name: 'Василий Петров',
    tagline: 'Я Вася, я делаю всякие штуки',
    taglineColor: '#6A5846',
    domain: 'my.ba3a.dev',
    logoBox: 400,
    logoX: 92,
    logoY: 115,
    nameSize: 70,
    taglineSize: 44,
  },
];

const TEXT_X = 560;
const TEXT_WIDTH = WIDTH - TEXT_X - 72;

/**
 * Breaks a text into lines no wider than `width`.
 *
 * @param {import('opentype.js').Font} font
 * @param {string} text
 * @param {number} size
 * @param {number} width
 * @returns {string[]}
 */
export function wrap(font, text, size, width) {
  /** @type {string[]} */
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.getAdvanceWidth(next, size) > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  if (lines.length !== 2) return lines;
  // Two lines: move the break so that they are as even as possible (no lone last word).
  const words = lines.join(' ').split(' ');
  let best = lines;
  let bestWidth = Infinity;
  for (let at = 1; at < words.length; at += 1) {
    const pair = [words.slice(0, at).join(' '), words.slice(at).join(' ')];
    const widest = Math.max(...pair.map((text) => font.getAdvanceWidth(text, size)));
    if (widest <= width && widest < bestWidth) {
      best = pair;
      bestWidth = widest;
    }
  }
  return best;
}

/**
 * The largest size, up to `size`, at which the text is at most `width` wide.
 *
 * @param {import('opentype.js').Font} font
 * @param {string} text
 * @param {number} size
 * @param {number} width
 */
export function fit(font, text, size, width) {
  return font.getAdvanceWidth(text, size) <= width ? size : Math.floor((size * width) / font.getAdvanceWidth(text, size));
}

/** @param {import('opentype.js').Font} font @param {string} text @param {number} x @param {number} y @param {number} size @param {string} fill */
function textPath(font, text, x, y, size, fill) {
  return `<path fill="${fill}" d="${font.getPath(text, x, y, size).toPathData(2)}"/>`;
}

/**
 * The inside of an SVG file of the brand folder: everything between the
 * `<svg>` element and its end, without the title.
 *
 * @param {string} svg
 */
function inner(svg) {
  const match = /<svg[^>]*>([\s\S]*)<\/svg>/.exec(svg);
  if (!match) throw new Error('not an SVG file');
  return match[1].replace(/<title>[^<]*<\/title>/, '').trim();
}

/**
 * @param {(typeof SITES)[number]} site
 * @returns {string} The picture as an SVG document.
 */
export function render(site) {
  const font = loadFont(join(root, site.font));
  const logo = inner(readFileSync(join(root, 'themes', site.theme, 'assets', 'brand', site.logo), 'utf8'));
  const scale = site.logoBox / 512;
  const parts = [];
  parts.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="${site.background}"/>`);
  if (site.frame) {
    parts.push(`<rect x="28" y="28" width="${WIDTH - 56}" height="${HEIGHT - 56}" rx="10" fill="none" stroke="${site.frame}" stroke-width="3"/>`);
  }
  parts.push(`<g transform="translate(${site.logoX} ${site.logoY}) scale(${scale})">${logo}</g>`);

  // The name, the accent rule, the tagline (one or two lines), the domain at the bottom.
  let y = 270;
  parts.push(textPath(font, site.name, TEXT_X, y, fit(font, site.name, site.nameSize, TEXT_WIDTH), site.ink));
  y += 36;
  parts.push(`<rect x="${TEXT_X}" y="${y}" width="64" height="6" rx="3" fill="${site.accent}"/>`);
  y += 6 + site.taglineSize + 22;
  for (const line of wrap(font, site.tagline, site.taglineSize, TEXT_WIDTH)) {
    parts.push(textPath(font, line, TEXT_X, y, site.taglineSize, site.taglineColor));
    y += Math.round(site.taglineSize * 1.25);
  }
  parts.push(textPath(font, site.domain, TEXT_X, HEIGHT - 72, 30, site.muted));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">\n<title>${site.domain}</title>\n${parts.join('\n')}\n</svg>\n`;
}

/** @returns {Promise<Map<string, string | Buffer>>} Path (relative to the repository) to content. */
export async function build() {
  const files = new Map();
  for (const site of SITES) {
    const svg = render(site);
    const base = join('themes', site.theme, 'assets', 'brand', 'social');
    files.set(`${base}.svg`, svg);
    files.set(`${base}.png`, await sharp(Buffer.from(svg), { density: 72 }).png({ compressionLevel: 9 }).toBuffer());
  }
  return files;
}

/** Writes the files that changed. @returns {Promise<string[]>} Paths written. */
export async function main(directory = root) {
  const written = [];
  for (const [file, content] of await build()) {
    const path = join(directory, file);
    const data = typeof content === 'string' ? Buffer.from(content) : content;
    if (existsSync(path) && readFileSync(path).equals(data)) continue;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
    written.push(file);
  }
  return written;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const written = await main();
  console.log(written.length ? `wrote ${written.join(', ')}` : 'all social pictures are up to date');
}
