/** Client side of the built-in PDF viewer (see src/viewerHtml.ts for the page). */
import { createPdfView, loadPdfjs, toBytes } from './pdfView.mjs';

const vscode = acquireVsCodeApi();
const config = JSON.parse(document.body.dataset.config);
const $ = (id) => document.getElementById(id);
const scrollEl = $('scroll'), outlineEl = $('outline'), pageNumEl = $('pageNum');

// Reloads (e.g. while a re-export replaces the file) are retried quietly this often.
const MAX_RELOAD_RETRIES = 3;
let reloadRetries = 0;

// Start fetching pdf.js right away: the bytes usually arrive while it loads.
const engine = loadPdfjs(config);
engine.catch(() => { /* reported by loadPdf */ });
let view = null;

function showStatus(text) {
  $('loading').style.display = text ? 'block' : 'none';
  $('loadingText').textContent = text;
}

function showError(message) {
  showStatus('');
  $('busy').hidden = true;
  $('error').style.display = 'block';
  $('error').textContent = message;
}

/** A load or reload failed. Reloads of a shown document are retried quietly first. */
function loadFailed(message, keepPosition) {
  if (keepPosition && view?.loaded && reloadRetries < MAX_RELOAD_RETRIES) {
    reloadRetries++;
    setTimeout(() => vscode.postMessage({ type: 'retry' }), 300);
    return;
  }
  reloadRetries = 0;
  showError('Error loading PDF:\n' + message);
}

async function loadPdf(data, keepPosition) {
  try {
    const { pdfjs, docOptions } = await engine;
    view ??= createPdfView({
      pdfjs,
      docOptions,
      scrollEl,
      pagesEl: $('pages'),
      onPage: (page) => {
        if (document.activeElement !== pageNumEl) { pageNumEl.value = page; }
        markOutline(page);
      },
      onScale: (scale) => { $('zoomLevel').textContent = Math.round(scale * 100) + '%'; },
      onLink: (url) => vscode.postMessage({ type: 'openLink', url }),
      onFirstRender: () => vscode.postMessage({ type: 'shown' }),
    });
    if (!await view.load(data, keepPosition)) { return; }
    reloadRetries = 0;
    showStatus('');
    $('busy').hidden = true;
    $('error').style.display = 'none';
    $('pageCount').textContent = view.pageCount;
    await loadOutline();
  } catch (err) {
    loadFailed(err?.message ?? String(err), keepPosition);
  }
}

// --- Bookmarks panel ---
let outline = [];

async function loadOutline() {
  outline = await view.getOutline();
  const items = outline.map((item) => {
    const el = document.createElement('button');
    el.className = 'outline-item';
    el.style.paddingLeft = 10 + item.level * 14 + 'px';
    el.textContent = item.title;
    el.title = item.title;
    el.onclick = () => view.scrollToPage(item.page, item.offset, true);
    return el;
  });
  outlineEl.replaceChildren(...items);
  $('toggleOutline').disabled = !items.length;
  if (!items.length) { outlineEl.hidden = true; }
  markOutline(view.page);
}

function markOutline(page) {
  if (!view || outlineEl.hidden) { return; }
  const offset = view.pageOffsetRatio(page) + 0.05;
  let active = -1;
  outline.forEach((item, i) => {
    if (item.page < page || (item.page === page && item.offset <= offset)) { active = i; }
  });
  Array.from(outlineEl.children).forEach((el, i) => el.classList.toggle('active', i === active));
}

$('toggleOutline').onclick = () => {
  outlineEl.hidden = !outlineEl.hidden;
  $('toggleOutline').setAttribute('aria-pressed', String(!outlineEl.hidden));
  if (view) { markOutline(view.page); }
};

// --- Toolbar ---
const pageUp = (smooth) => view.scrollToPage(
  view.pageOffsetRatio(view.page) > 0.02 ? view.page : view.page - 1, 0, smooth);
const pageDown = (smooth) => view.scrollToPage(view.page + 1, 0, smooth);
const whenLoaded = (fn) => () => { if (view?.loaded) { fn(); } };

$('prev').onclick = whenLoaded(() => pageUp(true));
$('next').onclick = whenLoaded(() => pageDown(true));
$('zoomIn').onclick = whenLoaded(() => view.zoomBy(1.2));
$('zoomOut').onclick = whenLoaded(() => view.zoomBy(1 / 1.2));
$('fitWidth').onclick = whenLoaded(() => view.fit('width'));
$('fitPage').onclick = whenLoaded(() => view.fit('page'));
$('download').onclick = () => vscode.postMessage({ type: 'download' });
// window.print() is a no-op inside VS Code webviews — hand off to the
// system PDF viewer, which has a working print dialog.
$('print').onclick = () => vscode.postMessage({ type: 'openExternal' });
$('openExternal').onclick = () => vscode.postMessage({ type: 'openExternal' });
pageNumEl.addEventListener('change', whenLoaded(() => view.scrollToPage(parseInt(pageNumEl.value, 10) || 1, 0, true)));

scrollEl.addEventListener('wheel', (e) => {
  if (e.ctrlKey && view?.loaded) { e.preventDefault(); view.zoomBy(e.deltaY < 0 ? 1.1 : 0.9); }
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (!view?.loaded || e.target === pageNumEl) { return; }
  const mod = e.ctrlKey || e.metaKey;
  let handled = true;
  if (mod && (e.key === '=' || e.key === '+')) { view.zoomBy(1.2); }
  else if (mod && e.key === '-') { view.zoomBy(1 / 1.2); }
  else if (mod && e.key === '0') { view.fit('width'); }
  else if (!mod && e.key === 'PageDown') { pageDown(false); }
  else if (!mod && e.key === 'PageUp') { pageUp(false); }
  else if (!mod && e.key === 'Home') { view.scrollToPage(1, 0, false); }
  else if (!mod && e.key === 'End') { view.scrollToPage(view.pageCount, 0, false); }
  else { handled = false; }
  if (handled) { e.preventDefault(); }
});

// The extension posts the bytes: on start-up ('ready') and whenever the file
// changes on disk (keepPosition), e.g. after a re-export.
window.addEventListener('message', ({ data: msg }) => {
  if (msg?.type === 'load') {
    const data = toBytes(msg.data);
    if (data) { loadPdf(data, !!msg.keepPosition); }
    else { loadFailed('The PDF data could not be read.', !!msg.keepPosition); }
  } else if (msg?.type === 'loadError') {
    loadFailed(msg.message, !!msg.keepPosition);
  } else if (msg?.type === 'generating') {
    $('error').style.display = 'none';
    if (view?.loaded) { $('busy').hidden = !msg.value; }
    else { showStatus(msg.value ? 'Generating PDF…' : 'Loading PDF…'); }
  }
});

vscode.postMessage({ type: 'ready' });
scrollEl.focus();
