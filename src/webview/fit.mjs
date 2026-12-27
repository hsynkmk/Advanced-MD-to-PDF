/**
 * Makes rendered Markdown fit the page: tables, code, equations and images that
 * are wider or taller than the printable area are wrapped or scaled down.
 *
 * Shared by the PDF export (headless Chrome) and the live preview, so both show
 * the same result. Must run once fonts, images and diagrams have loaded.
 */

const MIN_FONT = 8;       // px; below this a table is only shrunk as a last resort
const LONG_TOKENS = [24, 14];

/** Width inside an element's padding, in layout px (unaffected by ancestor zoom). */
function innerWidth(el) {
  const cs = getComputedStyle(el);
  return el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
}

function longestToken(text) {
  return text.split(/\s+/).reduce((max, token) => Math.max(max, token.length), 0);
}

/**
 * A table's natural column widths are kept when they fit. Otherwise long strings
 * (URLs, hashes) are allowed to break and the font is reduced; `prefer` decides
 * which happens first. Ordinary words are only split when nothing else helps.
 */
function fitTable(table, prefer) {
  const available = innerWidth(table.parentElement);
  if (available <= 0) { return; }
  const fits = () => table.offsetWidth <= available;
  const cells = Array.from(table.querySelectorAll('td, th'));
  const baseFont = parseFloat(getComputedStyle(table).fontSize);

  const breakLongTokens = () => {
    for (const limit of LONG_TOKENS) {
      if (fits()) { return; }
      for (const cell of cells) {
        if (longestToken(cell.textContent) > limit) { cell.classList.add('fit-break'); }
      }
    }
  };
  const tighten = () => {
    for (const pad of [8, 5]) {
      if (fits()) { return; }
      for (const cell of cells) { cell.style.padding = `4px ${pad}px`; }
    }
  };
  const shrink = () => {
    for (let size = Math.floor(baseFont) - 1; size >= MIN_FONT && !fits(); size--) {
      table.style.fontSize = size + 'px';
      if (size < 10) { for (const cell of cells) { cell.style.padding = '3px 4px'; } }
    }
  };

  if (fits()) {
    // Next to a wordy column, short cells ("Item 4") get squeezed onto two lines.
    const short = cells.filter((cell) => cell.textContent.trim().length <= 16 && !cell.querySelector('img, br'));
    short.forEach((cell) => { cell.style.whiteSpace = 'nowrap'; });
    if (!fits()) { short.forEach((cell) => { cell.style.whiteSpace = ''; }); }
    return;
  }
  for (const step of prefer === 'shrink' ? [tighten, shrink, breakLongTokens] : [breakLongTokens, tighten, shrink]) { step(); }
  if (fits()) { return; }

  // Very many columns: scale the table as far as stays legible, then split words.
  const ratio = available / table.offsetWidth;
  if (ratio < 0.6) {
    for (const cell of cells) { cell.classList.add('fit-break'); cell.style.padding = '2px'; }
  }
  if (!fits()) {
    // Borders never get thinner than 1px, so the first factor can fall slightly short.
    let zoom = available / table.offsetWidth;
    for (let i = 0; i < 4; i++) {
      table.style.zoom = String(zoom);
      const parent = table.parentElement;
      const width = (table.getBoundingClientRect().width / parent.getBoundingClientRect().width) * parent.offsetWidth;
      if (width <= available) { break; }
      zoom *= (available / width) * 0.995;
    }
  }
}

/** Unwrapped code: scale long lines down to the page; wrap only the extreme ones. */
function fitCode(pre) {
  const code = pre.querySelector('code');
  if (!code || getComputedStyle(code).whiteSpace !== 'pre') { return; }
  const available = innerWidth(pre);
  if (available <= 0 || code.scrollWidth <= available + 1) { return; }
  const size = parseFloat(getComputedStyle(pre).fontSize);
  const target = Math.floor(size * (available / code.scrollWidth) * 10) / 10;
  if (target >= 6) { pre.style.fontSize = target + 'px'; } else { pre.classList.add('fit-wrap'); }
}

function fitEquation(el) {
  const inner = el.firstElementChild;
  if (inner && el.clientWidth > 0 && inner.scrollWidth > el.clientWidth + 1) {
    el.style.zoom = String(el.clientWidth / inner.scrollWidth);
  }
}

/** Images with explicit width/height attributes would be squashed by the page limits. */
function fitImage(img) {
  const { naturalWidth: w, naturalHeight: h } = img;
  if (!w || !h || !img.offsetHeight) { return; }
  const attrW = parseFloat(img.getAttribute('width')), attrH = parseFloat(img.getAttribute('height'));
  if (attrW && img.offsetWidth < attrW - 1) { img.style.height = 'auto'; }
  if (attrH && img.offsetHeight < attrH - 1) { img.style.width = 'auto'; }
}

export function fitContent(root, { pageHeight, tables = 'wrap' }) {
  root.querySelectorAll('img').forEach(fitImage);
  root.querySelectorAll('.katex-display').forEach(fitEquation);
  root.querySelectorAll('pre:not(.mermaid)').forEach(fitCode);
  root.querySelectorAll('table').forEach((table) => fitTable(table, tables));

  // Short blocks look better whole, and moving them leaves only a small gap.
  root.querySelectorAll('pre:not(.mermaid), blockquote, .markdown-alert').forEach((el) => {
    if (el.offsetHeight < pageHeight * 0.18) { el.classList.add('keep-together'); }
  });
  // Moving a very tall row to the next page would leave most of this one empty.
  root.querySelectorAll('tr').forEach((row) => {
    if (row.offsetHeight > pageHeight * 0.4) { row.classList.add('tall-row'); }
  });
}
