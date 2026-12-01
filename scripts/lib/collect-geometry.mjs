// The in-page reader of scripts/geometry-check.mjs. It lives apart from scripts/lib/geometry.mjs
// because it runs in the browser (page.evaluate serialises it) and touches the DOM.

/**
 * Runs in the page. Reads the geometry the checks need; it must not use anything from this module.
 * @param {{ viewportWidth: number }} input
 */
export function collectGeometry({ viewportWidth }) {
  /** @param {Element | null} el */
  const edgesOf = (el) => {
    if (!el) return null;
    const box = el.getBoundingClientRect();
    return { left: box.left, right: box.right };
  };
  const header = document.querySelector('body > header');
  const main = document.querySelector('main');
  const footer = document.querySelector('body > footer');
  const landing = Boolean(document.querySelector('main .landing'));

  /** @param {Element} el */
  const describe = (el) => {
    const classes = [...el.classList].slice(0, 2).map((name) => `.${name}`).join('');
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${classes}`;
  };
  /** @param {CSSStyleDeclaration} style @param {'Top' | 'Bottom' | 'Left' | 'Right'} side */
  const hasBorder = (style, side) => {
    const width = parseFloat(style[`border${side}Width`]);
    const kind = style[`border${side}Style`];
    if (!(width > 0) || kind === 'none' || kind === 'hidden') return false;
    const color = style[`border${side}Color`];
    return !/^rgba\(.*,\s*0\)$/.test(color) && color !== 'transparent';
  };

  /** @param {Element} el True when an ancestor below <body> has a visible left or right border. */
  const insideBox = (el) => {
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up);
      if (hasBorder(style, 'Left') || hasBorder(style, 'Right')) return true;
    }
    return false;
  };
  const docsPage = document.querySelector('.docs-page');
  const docsColumn = docsPage ? edgesOf(docsPage.querySelector(':scope > h1') ?? docsPage.querySelector(':scope > p')) : null;

  /** @type {Map<string, { selector: string, left: number, right: number, fullBleedAllowed: boolean, reference: { left: number, right: number } | null, count: number }>} */
  const found = new Map();
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('table, pre, svg, template, script, style, [hidden], [aria-hidden="true"]')) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.display.startsWith('inline')) continue;
    const box = el.getBoundingClientRect();
    if (box.width === 0) continue;
    const isHr = el.tagName === 'HR';
    const horizontal = hasBorder(style, 'Top') || hasBorder(style, 'Bottom');
    const boxed = hasBorder(style, 'Left') || hasBorder(style, 'Right');
    if (!isHr && (!horizontal || boxed)) continue;
    if (insideBox(el)) continue;
    const selector = describe(el);
    const fullBleedAllowed = Boolean(el.closest('.landing'));
    const reference = docsColumn && el.closest('.docs-page') ? docsColumn : null;
    const key = `${selector}|${Math.round(box.left)}|${Math.round(box.right)}|${fullBleedAllowed}|${reference !== null}`;
    const previous = found.get(key);
    if (previous) previous.count += 1;
    else found.set(key, { selector, left: box.left, right: box.right, fullBleedAllowed, reference, count: 1 });
  }
  const rules = [...found.values()].map(({ count, selector, ...rest }) => ({ ...rest, selector: count > 1 ? `${selector} (x${count})` : selector }));

  return {
    frame: { header: edgesOf(header), main: edgesOf(main), footer: edgesOf(footer), landing },
    rules,
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth,
  };
}
