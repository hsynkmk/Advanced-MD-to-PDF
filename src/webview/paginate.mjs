/**
 * Estimates where Chrome will break pages, for the guides in the fast preview.
 * An approximation of print layout: the "Exact pages" mode shows the real thing.
 */

/**
 * @typedef {object} Block
 * @property {'text'|'solid'|'heading'|'break'} kind  solid = never split; break = manual page break
 * @property {number} top
 * @property {number} bottom
 * @property {number} [lineHeight]  text only
 * @property {number} [repeat]      height of a table header repeated after a break before this row
 */

/**
 * @param {Block[]} blocks in document order
 * @param {number} pageHeight
 * @returns {number[]} y positions at which a new page starts
 */
export function computePageBreaks(blocks, pageHeight) {
  const breaks = [];
  let start = 0;         // y at the top of the current page
  let pageUsed = 0;      // space taken by a repeated table header
  let headingTop = null; // start of the run of headings directly above the current block
  const limit = () => start + pageHeight - pageUsed;
  const breakAt = (y, repeat = 0) => {
    breaks.push(y);
    start = y;
    pageUsed = repeat;
  };

  blocks.forEach((block, i) => {
    if (block.kind === 'break') {
      const next = blocks[i + 1];
      if (i > 0 && next) { breakAt(next.top); }
      headingTop = null;
      return;
    }

    // A heading stays with what follows it, so the break goes above the heading.
    const keepFrom = headingTop !== null && headingTop > start + 1 ? headingTop : block.top;
    if (block.kind === 'heading') {
      headingTop ??= block.top;
      if (block.bottom > limit()) { breakAt(keepFrom, 0); headingTop = keepFrom; }
      return;
    }
    headingTop = null;

    if (block.kind === 'text') {
      const line = block.lineHeight || 20;
      let top = block.top;
      while (block.bottom > limit() + 1) {
        const total = Math.max(1, Math.round((block.bottom - top) / line));
        // At least three lines stay on each side of a break (CSS orphans/widows).
        const fit = Math.min(Math.floor((limit() - top) / line), total - 3);
        if (fit >= 3) {
          top += fit * line;
          breakAt(top);
        } else if (top === block.top && keepFrom > start + 1) {
          breakAt(keepFrom);
        } else {
          top = limit();
          breakAt(top);
        }
      }
      return;
    }

    if (block.bottom > limit() + 1 && keepFrom > start + 1) { breakAt(keepFrom, block.repeat); }
    while (block.bottom > limit() + 1) { breakAt(limit()); } // taller than a page
  });
  return breaks;
}

const SOLID = 'img, video, .mermaid, .katex-display, .keep-together, .cover, hr';
const CONTAINERS = 'div, section, nav, blockquote, details, ul, ol, li, dl, table, thead, tbody, tfoot, .markdown-alert';

/** Describe rendered content as blocks, with positions relative to `root`. */
export function collectBlocks(root) {
  const zoom = root.getBoundingClientRect().width / root.offsetWidth || 1;
  const origin = root.getBoundingClientRect().top;
  const blocks = [];
  const add = (kind, el, extra) => {
    const rect = el.getBoundingClientRect();
    if (!rect.height && kind !== 'break') { return; }
    blocks.push({ kind, top: (rect.top - origin) / zoom, bottom: (rect.bottom - origin) / zoom, ...extra });
  };
  const visit = (el) => {
    if (el.matches('.page-break')) { add('break', el); }
    else if (el.matches('h1, h2, h3, h4, h5, h6, summary')) { add('heading', el); }
    else if (el.matches(SOLID)) { add('solid', el); }
    else if (el.matches('tr')) {
      const head = el.closest('table')?.tHead;
      if (el.classList.contains('tall-row')) { add('text', el, { lineHeight: 20 }); }
      else { add('solid', el, { repeat: head && !head.contains(el) ? head.getBoundingClientRect().height / zoom : 0 }); }
    }
    else if (el.matches(CONTAINERS) && Array.from(el.children).some((c) => c.matches(`${CONTAINERS}, ${SOLID}, p, pre, tr, h1, h2, h3, h4, h5, h6`))) {
      for (const child of el.children) { visit(child); }
    }
    else if (el.querySelector(SOLID)) { add('solid', el); }
    else { add('text', el, { lineHeight: parseFloat(getComputedStyle(el).lineHeight) || 20 }); }
  };
  for (const child of root.children) { visit(child); }
  return blocks;
}
