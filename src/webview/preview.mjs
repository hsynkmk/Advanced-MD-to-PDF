/** Client side of the live preview (see src/previewHtml.ts for the page). */
import { fitContent } from './fit.mjs';
import { collectBlocks, computePageBreaks } from './paginate.mjs';
import { createPdfView, loadPdfjs, toBytes } from './pdfView.mjs';

const vscode = acquireVsCodeApi();
const config = JSON.parse(document.body.dataset.config);
const $ = (id) => document.getElementById(id);
const scrollEl = $('scroll'), page = $('page'), content = $('content'), guides = $('guides');
const pdfScroll = $('pdfScroll');

const PAD = 24;                 // padding around the sheet, see previewHtml.ts
const SYNC_QUIET_MS = 250;      // ignore scroll events this long after scrolling programmatically

let mode = 'fast';
let generation = 0;
let info = null;                // last update message
let pageZoom = 1;
let lineCount = 1;
let quietUntil = 0;
let lastLine = null;            // last line the editor asked for

// ---------------------------------------------------------------- Mermaid

let mermaidReady = null;
/** Finished diagrams by theme + source, so typing elsewhere does not redraw them. */
const diagrams = new Map();

function loadMermaid() {
  mermaidReady ??= import(config.mermaid).then((mod) => mod.default || mod);
  return mermaidReady;
}

/** Fill in diagrams that were already drawn; returns the nodes still to render. */
function reuseDiagrams(theme) {
  return Array.from(content.querySelectorAll('pre.mermaid')).filter((node) => {
    const svg = diagrams.get(theme + '\n' + node.textContent);
    if (svg) { node.innerHTML = svg; }
    return !svg;
  });
}

let diagramId = 0;

/**
 * Diagrams are drawn on a hidden stage: inside the sheet, which is zoomed to fit the
 * panel, Mermaid would measure its labels too small and cut them off.
 */
async function renderDiagrams(nodes, theme, gen) {
  const stage = $('stage');
  stage.style.width = info.page.contentWidth + 'px';
  let mermaid;
  try {
    mermaid = await loadMermaid();
  } catch (e) {
    console.error('Mermaid could not be loaded', e);
    return;
  }
  if (gen !== generation) { return; }
  mermaid.initialize({ startOnLoad: false, theme, securityLevel: 'strict', suppressErrorRendering: true });
  for (const node of nodes) {
    if (gen !== generation) { return; } // a newer render replaced the content
    const source = node.textContent;
    try {
      const { svg } = await mermaid.render(`diagram-${++diagramId}`, source, stage);
      if (diagrams.size > 200) { diagrams.clear(); }
      diagrams.set(theme + '\n' + source, svg);
      node.innerHTML = svg;
    } catch (e) {
      node.classList.add('mermaid-error');
      node.textContent = 'Diagram error: ' + (e?.message ?? e) + '\n\n' + source;
    }
  }
}

// ---------------------------------------------------------------- Layout

/** Size the sheet to the real paper and shrink it to fit the panel when needed. */
function layoutPage() {
  if (!info) { return; }
  const { width, contentWidth, contentHeight, scale, margins: m } = info.page;
  page.style.width = width + 'px';
  page.style.padding = `${m.top}px ${m.right}px ${m.bottom}px ${m.left}px`;
  content.style.width = contentWidth + 'px';
  content.style.zoom = String(scale);
  content.style.setProperty('--page-height', contentHeight + 'px');
  const available = scrollEl.clientWidth - 2 * PAD;
  if (available > 0) { pageZoom = Math.min(1, available / width); }
  page.style.zoom = String(pageZoom);
}

function drawGuides() {
  guides.replaceChildren();
  if (!info || mode !== 'fast' || !scrollEl.clientWidth) { return; }
  const { contentHeight, scale, margins } = info.page;
  const breaks = computePageBreaks(collectBlocks(content), contentHeight);
  breaks.forEach((y, i) => {
    const guide = document.createElement('div');
    guide.className = 'page-guide';
    guide.style.top = margins.top + y * scale + 'px';
    guide.dataset.label = `Page ${i + 2}`;
    guides.appendChild(guide);
  });
  $('status').textContent = `≈ ${breaks.length + 1} page${breaks.length ? 's' : ''}`;
}

let guideTimer;
function contentChanged() {
  anchors = null;
  clearTimeout(guideTimer);
  guideTimer = setTimeout(drawGuides, 80);
}

new ResizeObserver(() => { keepLine(layoutPage); }).observe(scrollEl);
// Diagrams, images and fonts change the height after the first layout.
new ResizeObserver(contentChanged).observe(content);

// ---------------------------------------------------------------- Scroll sync
//
// Both directions map between editor lines and scroll offsets by interpolating
// between known anchors: tagged blocks (fast view) or headings (exact view).

/** Sorted [line, y] pairs, or null when they must be measured again. */
let anchors = null;
let pdfAnchors = [];

function measureAnchors() {
  const origin = content.getBoundingClientRect();
  // Rendered height, independent of how this Chromium reports zoomed rectangles.
  const height = content.offsetHeight * (info.page.scale || 1) * pageZoom;
  const top = PAD + info.page.margins.top * pageZoom;
  const out = [[0, 0]];
  for (const el of content.querySelectorAll('[data-line]')) {
    if (el.closest('.footnotes')) { continue; } // rendered far from their source
    const line = Number(el.dataset.line);
    const y = top + ((el.getBoundingClientRect().top - origin.top) / (origin.height || 1)) * height;
    const last = out[out.length - 1];
    if (line > last[0] && y >= last[1]) { out.push([line, y]); }
  }
  return closeAnchors(out, top + height);
}

function closeAnchors(list, end) {
  const last = list[list.length - 1];
  if (lineCount > last[0]) { list.push([lineCount, Math.max(end, last[1])]); }
  return list;
}

function currentAnchors() {
  if (mode === 'exact') {
    if (!pdfView?.loaded) { return [[0, 0]]; }
    const list = [[0, 0]];
    for (const a of pdfAnchors) {
      const y = pdfView.positionTop(a), last = list[list.length - 1];
      if (a.line > last[0] && y >= last[1]) { list.push([a.line, y]); }
    }
    return closeAnchors(list, pdfScroll.scrollHeight);
  }
  if (!info) { return [[0, 0]]; }
  anchors ??= measureAnchors();
  return anchors;
}

/** Map a value from column `from` to the other column of the anchor list. */
function interpolate(list, value, from) {
  const to = 1 - from;
  let i = 0;
  while (i < list.length - 1 && list[i + 1][from] <= value) { i++; }
  const a = list[i], b = list[i + 1];
  if (!b || b[from] === a[from]) { return a[to]; }
  return a[to] + ((value - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
}

const activeScroll = () => (mode === 'exact' ? pdfScroll : scrollEl);

function scrollToLine(line) {
  lastLine = line;
  quietUntil = Date.now() + SYNC_QUIET_MS;
  activeScroll().scrollTop = line <= 0 ? 0 : interpolate(currentAnchors(), line, 0);
}

function lineAtTop() {
  const top = activeScroll().scrollTop;
  return top <= 0 ? 0 : interpolate(currentAnchors(), top, 1);
}

/** Change the layout without losing the reader's place. */
function keepLine(change) {
  const line = info && activeScroll().clientHeight ? lineAtTop() : 0;
  change();
  anchors = null;
  if (line > 0) {
    quietUntil = Date.now() + SYNC_QUIET_MS;
    activeScroll().scrollTop = interpolate(currentAnchors(), line, 0);
  }
}

let scrollRaf = 0;
for (const el of [scrollEl, pdfScroll]) {
  el.addEventListener('scroll', () => {
    if (scrollRaf || !info || !info.scrollSync || Date.now() < quietUntil || el !== activeScroll()) { return; }
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      vscode.postMessage({ type: 'scrolled', line: lineAtTop() });
    });
  });
}

content.addEventListener('dblclick', (e) => {
  const el = e.target.closest('[data-line]');
  if (el) { vscode.postMessage({ type: 'revealLine', line: Number(el.dataset.line) }); }
});

// ---------------------------------------------------------------- Exact pages

let pdfView = null;
let engine = null;
let pdfToken = 0;

async function showPdf(msg) {
  const token = ++pdfToken;
  const data = toBytes(msg.data);
  if (!data) { return showError('The PDF data could not be read.'); }
  engine ??= loadPdfjs(config);
  const { pdfjs, docOptions } = await engine;
  pdfView ??= createPdfView({
    pdfjs,
    docOptions,
    scrollEl: pdfScroll,
    pagesEl: $('pdfPages'),
    onLink: (url) => vscode.postMessage({ type: 'openLink', href: url }),
  });
  const first = !pdfView.loaded;
  quietUntil = Date.now() + SYNC_QUIET_MS;
  if (!await pdfView.load(data, !msg.resetScroll) || token !== pdfToken) { return; }
  $('pdfLoading').hidden = true;
  $('status').textContent = `${pdfView.pageCount} page${pdfView.pageCount === 1 ? '' : 's'}`;

  // Bookmarks and Markdown headings are both in document order; pair them by text.
  const outline = await pdfView.getOutline();
  if (token !== pdfToken) { return; }
  const norm = (s) => s.replace(/\s+/g, '').toLowerCase();
  let next = 0;
  pdfAnchors = [];
  for (const heading of msg.headings) {
    const i = outline.findIndex((o, k) => k >= next && norm(o.title) === norm(heading.text));
    if (i < 0) { continue; }
    pdfAnchors.push({ line: heading.line, page: outline[i].page, offset: outline[i].offset });
    next = i + 1;
  }
  if (first && lastLine !== null && info?.scrollSync) { scrollToLine(lastLine); }
}

function setMode(next, notify) {
  if (next !== mode) {
    const line = info ? lineAtTop() : 0;
    mode = next;
    scrollEl.hidden = mode === 'exact';
    pdfScroll.hidden = mode !== 'exact';
    $('pdfLoading').hidden = !!pdfView?.loaded;
    $('status').textContent = '';
    if (mode === 'fast') { layoutPage(); anchors = null; drawGuides(); }
    lastLine = line;
    scrollToLine(line);
  }
  $('exact').checked = mode === 'exact';
  if (notify) { vscode.postMessage({ type: 'setMode', value: mode }); }
}

// ---------------------------------------------------------------- Messages

function showError(message) {
  $('error').style.display = message ? 'block' : 'none';
  $('error').textContent = message || '';
}

function update(msg) {
  const gen = ++generation;
  const scrollTop = scrollEl.scrollTop;
  info = msg;
  lineCount = Math.max(1, msg.lineCount);
  showError('');
  $('doc-styles').textContent = msg.styles;
  content.className = 'markdown-body ' + msg.bodyClass;
  content.innerHTML = msg.content;
  $('theme').value = msg.toolbar.theme;
  $('format').value = msg.toolbar.format;
  $('landscape').checked = msg.toolbar.landscape;
  vscode.setState(msg.state);

  layoutPage();
  const fit = () => {
    if (gen !== generation) { return; }
    fitContent(content, { pageHeight: msg.page.contentHeight, tables: msg.tables });
    contentChanged();
  };
  const pending = msg.hasMermaid ? reuseDiagrams(msg.mermaidTheme) : [];
  fit();
  quietUntil = Date.now() + SYNC_QUIET_MS;
  scrollEl.scrollTop = msg.resetScroll ? 0 : scrollTop;
  setMode(msg.mode, false);
  if (msg.resetScroll) { lastLine = null; pdfScroll.scrollTop = 0; }
  if (pending.length) { renderDiagrams(pending, msg.mermaidTheme, gen).then(contentChanged); }
}

window.addEventListener('message', ({ data: msg }) => {
  switch (msg?.type) {
    case 'update': update(msg); break;
    case 'pdf': showPdf(msg).catch((e) => showError('Preview error:\n' + (e?.message ?? e))); break;
    case 'scrollTo': if (info) { scrollToLine(msg.line); } break;
    case 'error': showError('Preview error:\n' + msg.message); break;
    case 'rendering': $('pdfBusy').hidden = !msg.value; break;
    case 'exporting':
      $('export').disabled = $('exportAs').disabled = msg.value;
      $('export').textContent = msg.value ? 'Exporting…' : 'Export to PDF';
      break;
  }
});

// Links: #anchors scroll inside the preview; everything else is opened by the
// extension (web links externally, relative files in VS Code). Capture phase so
// the webview host does not navigate the frame first.
window.addEventListener('click', (e) => {
  const a = e.target?.closest?.('a[href]');
  if (!a || !content.contains(a)) { return; }
  const href = a.getAttribute('href') || '';
  e.preventDefault();
  e.stopPropagation();
  if (href.startsWith('#')) {
    const raw = href.slice(1);
    let decoded = raw;
    try { decoded = decodeURIComponent(raw); } catch { /* keep raw */ }
    const target = document.getElementById(raw) || document.getElementById(decoded) ||
      document.getElementsByName(decoded)[0];
    if (target) { target.scrollIntoView({ block: 'start' }); }
    return;
  }
  vscode.postMessage({ type: 'openLink', href });
}, true);

$('theme').addEventListener('change', (e) => vscode.postMessage({ type: 'setTheme', value: e.target.value }));
$('format').addEventListener('change', (e) => vscode.postMessage({ type: 'setFormat', value: e.target.value }));
$('landscape').addEventListener('change', (e) => vscode.postMessage({ type: 'setOrientation', value: e.target.checked }));
$('exact').addEventListener('change', (e) => setMode(e.target.checked ? 'exact' : 'fast', true));
$('export').addEventListener('click', () => vscode.postMessage({ type: 'export' }));
$('exportAs').addEventListener('click', () => vscode.postMessage({ type: 'exportAs' }));

vscode.postMessage({ type: 'ready' });
