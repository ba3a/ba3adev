// In-page readers of the layout tests. Each function runs in the browser (page.evaluate serialises
// it), so it must not use anything from this module and must return plain data. The comparisons
// run in Node, with scripts/lib/geometry.mjs.

/**
 * Reads the boxes and computed styles of one page that the layout tests compare.
 *
 * @param {{ typography: string[] }} input Names of the computed properties that make up typography.
 */
export function measurePage({ typography }) {
  /** @param {string} value */
  const px = (value) => Number.parseFloat(value) || 0;
  /** @param {Element} el */
  const rectOf = (el) => {
    const box = el.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  };
  /** @param {Element} el */
  const describe = (el) => {
    const classes = [...el.classList].slice(0, 2).map((name) => `.${name}`).join('');
    return `${el.tagName.toLowerCase()}${classes}`;
  };
  /** @param {Element} el */
  const visible = (el) => {
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
  };
  /** True when an ancestor below the post body clips or scrolls its content, as a carousel or a map does. */
  /** @param {Element} el @param {Element} body */
  const insideClip = (el, body) => {
    for (let up = el.parentElement; up && up !== body; up = up.parentElement) {
      if (getComputedStyle(up).overflowX !== 'visible') return true;
    }
    return false;
  };
  /** @param {Element} el */
  const typographyOf = (el) => {
    const style = /** @type {Record<string, string>} */ (/** @type {unknown} */ (getComputedStyle(el)));
    return Object.fromEntries(typography.map((name) => [name, style[name]]));
  };

  const main = document.querySelector('main');
  const header = document.querySelector('body > header');
  const footer = document.querySelector('body > footer');
  const landing = Boolean(document.querySelector('main .landing'));
  const root = px(getComputedStyle(document.documentElement).fontSize);

  /** @param {Element | null} el */
  const sidePadding = (el) => (el ? { left: px(getComputedStyle(el).paddingLeft), right: px(getComputedStyle(el).paddingRight) } : null);

  // The footer text: where the text sits inside the footer.
  const footerTexts = footer
    ? [...footer.querySelectorAll('p')].filter(visible).map((p) => {
        const range = document.createRange();
        range.selectNodeContents(p);
        const text = range.getBoundingClientRect();
        return { label: describe(p), textAlign: getComputedStyle(p).textAlign, block: rectOf(p), text: { left: text.left, right: text.right } };
      })
    : [];

  // The lists of posts: borders, padding and the gaps between neighbours.
  const lists = [...document.querySelectorAll('main ol.post-list')].map((list) => {
    const items = [...list.querySelectorAll(':scope > .post-item')];
    const data = items.map((el, index) => {
      const style = getComputedStyle(el);
      const box = rectOf(el);
      const link = el.querySelector(':scope > h2 > a, :scope > h3 > a');
      const next = items[index + 1];
      return {
        label: `item ${index + 1} (${link?.getAttribute('href') ?? 'no link'})`,
        href: link?.getAttribute('href') ?? null,
        full: Boolean(el.querySelector(':scope > .post-body')),
        borderBottom: { width: style.borderBottomWidth, style: style.borderBottomStyle, color: style.borderBottomColor },
        paddingTop: px(style.paddingTop),
        paddingBottom: px(style.paddingBottom),
        box,
        // The space the item gives the rule: its own padding below, and the padding of the next item above.
        above: px(style.paddingBottom),
        below: next ? px(getComputedStyle(next).paddingTop) : null,
      };
    });
    const after = list.nextElementSibling;
    const lastItem = data.at(-1);
    return {
      items: data,
      // The space from the content of the last item to the link under the list: its padding and the gap to the link.
      tailGap: after && lastItem && after.matches('.all-posts, .all-projects') ? lastItem.paddingBottom + after.getBoundingClientRect().top - lastItem.box.bottom : null,
    };
  });

  // The links under the home sections.
  const muted = document.createElement('span');
  muted.style.color = 'var(--coffer-muted)';
  document.body.append(muted);
  const mutedColor = getComputedStyle(muted).color;
  muted.remove();
  const sectionLinks = [...document.querySelectorAll('.all-projects, .all-posts, .secondary-links')].map((el) => {
    const style = getComputedStyle(el);
    const previous = el.previousElementSibling;
    return {
      label: describe(el),
      kind: el.classList.contains('secondary-links') ? 'secondary' : 'section',
      fontSize: px(style.fontSize),
      color: style.color,
      gapAbove: previous ? el.getBoundingClientRect().top - previous.getBoundingClientRect().bottom : null,
    };
  });

  // Wide content of a post body.
  const bodies = [...document.querySelectorAll('main .post-body')].map((body) => ({
    label: body.closest('.post-item') ? `post body in ${body.closest('.post-item')?.querySelector('a')?.getAttribute('href') ?? 'a list item'}` : 'post body',
    inList: Boolean(body.closest('.post-item')),
    column: rectOf(body),
    wide: [...body.querySelectorAll('pre, table, figure, .carousel, .carousel-track, img')]
      .filter((el) => visible(el) && !insideClip(el, body) && !el.parentElement?.closest('table'))
      .map((el) => ({
        label: describe(el),
        isTable: el.tagName === 'TABLE',
        box: rectOf(el),
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        overflowX: getComputedStyle(el).overflowX,
      })),
    typography: Object.fromEntries(
      ['p', 'h2', 'h3', 'h4', 'blockquote', 'li', 'pre', 'figcaption'].flatMap((tag) => {
        const el = body.querySelector(tag);
        return el ? [[tag, typographyOf(el)]] : [];
      }),
    ),
  }));

  return {
    mainWidth: main ? main.getBoundingClientRect().width : null,
    wideColumn: Boolean(document.querySelector('.docs-layout, main > .project-cards')),
    landing,
    root,
    sidePadding: { header: sidePadding(header), main: sidePadding(main), footer: sidePadding(footer) },
    footerTexts,
    lists,
    sectionLinks,
    mutedColor,
    bodies,
  };
}

/**
 * Reads the header mark and the page colours under the system scheme and under both values of
 * `data-theme`. It restores the attribute.
 */
export function measureSchemes() {
  const html = document.documentElement;
  const before = html.getAttribute('data-theme');
  const title = document.querySelector('.site-header .site-title');
  /** @type {Record<string, { mark: string, background: string, color: string }>} */
  const states = {};
  for (const state of ['system', 'light', 'dark']) {
    if (state === 'system') html.removeAttribute('data-theme');
    else html.setAttribute('data-theme', state);
    states[state] = {
      mark: title ? getComputedStyle(title, '::before').backgroundImage : '',
      background: getComputedStyle(document.body).backgroundColor,
      color: getComputedStyle(document.body).color,
    };
  }
  if (before === null) html.removeAttribute('data-theme');
  else html.setAttribute('data-theme', before);
  return states;
}
