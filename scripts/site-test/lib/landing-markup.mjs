// The markup of a landing page that `npm run check:real` looks for: the section markers of a
// landing file, which themes/ba3a/templates/partials/landing.njk cuts the text at, and the
// wrapper that themes/ba3a/templates/project-tool.njk puts around the sections.

/**
 * @param {string} html A built page.
 * @returns {boolean} Whether an element of the markup is still a section marker. Text that names
 *   the marker, escaped code samples included, is not one.
 */
export function hasSectionMarker(html) {
  return /<[^<>]*\sclass=(["'])(?:(?!\1)[^<>])*?(?<![^\s"'])section-marker(?=\1|\s)/.test(html);
}

/**
 * @param {string} html A built page.
 * @returns {string | undefined} The `style` of the landing wrapper, empty when it has none;
 *   undefined when the page has no wrapper.
 */
export function landingStyle(html) {
  const wrapper = /<div\b(?=[^<>]*\sclass="landing )[^<>]*>/.exec(html)?.[0];
  return wrapper === undefined ? undefined : /\sstyle="([^"]*)"/.exec(wrapper)?.[1] ?? '';
}

/**
 * @param {string} markdown The text of a landing file.
 * @returns {boolean} Whether a line outside the fenced code blocks starts with a section marker.
 */
export function sourceHasSectionMarker(markdown) {
  const text = markdown.replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))/gm, '');
  return /^ {0,3}<div\b[^<>]*\sclass="section-marker"/m.test(text);
}
