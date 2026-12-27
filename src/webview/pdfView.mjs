/**
 * Scrollable pdf.js view: lazy page rendering, selectable text, links, zoom and
 * fit modes. Used by the PDF viewer and by the preview's "Exact pages" mode.
 */

// Largest canvas (in device pixels) per page, like pdf.js' own viewer; above
// this the page is rendered at a lower resolution instead of exhausting memory.
const MAX_CANVAS_PIXELS = 16777216;
const FIT_PADDING = 56;

/**
 * Load pdf.js and start its worker. Resolves to { pdfjs, docOptions } for createPdfView.
 *
 * The worker must not request anything from VS Code itself: the webview's service
 * worker cannot tell which webview a worker belongs to, so each such request hangs
 * for 30 seconds before it fails. The page therefore fetches the worker's code (and,
 * with useWorkerFetch off, fonts and character maps) and hands it over.
 */
export async function loadPdfjs(config) {
  const [pdfjs, code] = await Promise.all([
    import(config.pdfjs),
    fetch(config.pdfWorker).then((res) => {
      if (!res.ok) { throw new Error(`Could not load the PDF engine (${res.status}).`); }
      return res.text();
    }),
  ]);
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  // One worker for all documents: passed explicitly, it survives destroying a document.
  const worker = new pdfjs.PDFWorker({ port: new Worker(url, { type: 'module' }) });
  return { pdfjs, docOptions: { ...config.docOptions, worker, useWorkerFetch: false } };
}

/**
 * @param {object} o
 * @param {any} o.pdfjs            the pdf.js module, from loadPdfjs()
 * @param {object} o.docOptions    getDocument() options, from loadPdfjs()
 * @param {HTMLElement} o.scrollEl scroll container (must be positioned)
 * @param {HTMLElement} o.pagesEl  element the pages are created in
 * @param {(page: number) => void} [o.onPage]
 * @param {(scale: number) => void} [o.onScale]
 * @param {(url: string) => void} [o.onLink]
 * @param {() => void} [o.onFirstRender] first page painted after a load
 */
export function createPdfView(o) {
  const { pdfjs, scrollEl, pagesEl } = o;
  let doc = null;
  let scale = 1;
  let viewports = [];      // unscaled (scale 1) viewports per page
  let wrappers = [];       // .page-wrap per page
  let renderedScale = [];  // scale a page was last rendered at (0 = not rendered)
  let renderTasks = [];    // in-flight { scale, task, textLayer } per page
  let currentPage = 1;
  let loadToken = 0;
  let painted = false;
  // 'width' | 'page' | null (manual zoom). The active fit is re-applied when
  // the panel is resized; manual zoom sticks until a fit is chosen.
  let fitMode = 'width';

  function cancelRender(i) {
    const r = renderTasks[i];
    if (!r) { return; }
    try { r.task && r.task.cancel(); } catch { /* already finished */ }
    try { r.textLayer && r.textLayer.cancel(); } catch { /* already finished */ }
    renderTasks[i] = null;
  }

  /** Load PDF bytes; with `keepPosition` the page, offset and zoom survive the swap. */
  async function load(data, keepPosition) {
    const token = ++loadToken;
    const pdf = await pdfjs.getDocument({ data, ...o.docOptions }).promise;
    // Only page 1 is needed to start; other pages assume its size until measured below.
    const first = token === loadToken ? await pdf.getPage(1) : null;
    if (token !== loadToken) { pdf.destroy(); return false; }

    const previous = keepPosition && doc
      ? { page: currentPage, offset: pageOffsetRatio(currentPage) }
      : null;

    // Swap in the new document only once it is ready (no flash, no duplicates).
    renderTasks.forEach((_, i) => cancelRender(i));
    renderTasks = [];
    if (doc) { doc.destroy(); }
    doc = pdf;
    painted = false;
    const vp = first.getViewport({ scale: 1 });
    viewports = []; wrappers = []; renderedScale = [];
    const fragment = document.createDocumentFragment();
    for (let i = 1; i <= pdf.numPages; i++) {
      const wrap = document.createElement('div');
      wrap.className = 'page-wrap';
      wrap.dataset.page = i;
      fragment.appendChild(wrap);
      viewports[i] = vp;
      wrappers[i] = wrap;
      renderedScale[i] = 0;
    }
    pagesEl.replaceChildren(fragment);

    if (previous) {
      applyScale((fitMode && fitScaleFor(fitMode)) || scale);
      scrollToPage(previous.page, previous.offset, false);
    } else {
      currentPage = 1;
      setScale(fitScaleFor('width') || scale, 'width');
      scrollToPage(1, 0, false);
    }
    observeVisibility();
    measurePages(pdf, token).catch((err) => console.error('Page sizes unavailable', err));
    return true;
  }

  /** Correct the size of pages that differ from page 1 (mixed-size PDFs). */
  async function measurePages(pdf, token) {
    let changed = false;
    for (let i = 2; i <= pdf.numPages; i++) {
      const vp = (await pdf.getPage(i)).getViewport({ scale: 1 });
      if (token !== loadToken) { return; }
      if (Math.abs(vp.width - viewports[i].width) > 0.5 || Math.abs(vp.height - viewports[i].height) > 0.5) {
        viewports[i] = vp;
        cancelRender(i);
        renderedScale[i] = 0;
        changed = true;
      }
    }
    if (changed) { keepPlace(applyLayout); renderVisible(); }
  }

  function applyLayout() {
    for (let i = 1; i < wrappers.length; i++) {
      const style = wrappers[i].style;
      style.width = Math.floor(viewports[i].width * scale) + 'px';
      style.height = Math.floor(viewports[i].height * scale) + 'px';
      style.setProperty('--scale-factor', String(scale));
    }
    o.onScale?.(scale);
  }

  /** Clickable overlays for link annotations (internal destinations and URLs). */
  async function renderLinks(page, viewport, wrap) {
    const annotations = await page.getAnnotations({ intent: 'display' });
    const layer = document.createElement('div');
    layer.className = 'link-layer';
    for (const a of annotations) {
      if (a.subtype !== 'Link' || !a.rect) { continue; }
      const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(a.rect);
      const el = document.createElement('a');
      // In percent, so links stay in place while a zoomed page waits to be redrawn.
      el.style.left = (100 * Math.min(x1, x2)) / viewport.width + '%';
      el.style.top = (100 * Math.min(y1, y2)) / viewport.height + '%';
      el.style.width = (100 * Math.abs(x2 - x1)) / viewport.width + '%';
      el.style.height = (100 * Math.abs(y2 - y1)) / viewport.height + '%';
      const url = a.url || a.unsafeUrl;
      if (url) {
        el.title = url;
        el.addEventListener('click', (e) => { e.preventDefault(); o.onLink?.(url); });
      } else if (a.dest) {
        el.title = 'Go to ' + (typeof a.dest === 'string' ? '#' + a.dest : 'destination');
        el.addEventListener('click', (e) => { e.preventDefault(); goToDestination(a.dest); });
      } else {
        continue;
      }
      layer.appendChild(el);
    }
    if (layer.childElementCount) { wrap.appendChild(layer); }
  }

  /** Resolve a PDF destination to { page, offset } (offset = fraction of the page height). */
  async function resolveDestination(dest) {
    if (!doc) { return null; }
    const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(explicit)) { return null; }
    const ref = explicit[0];
    const page = 1 + (typeof ref === 'object' && ref !== null ? await doc.getPageIndex(ref) : Number(ref));
    const vp = viewports[page];
    let offset = 0;
    // [ref, {name: 'XYZ'}, left, top, zoom] — top is in PDF units from the bottom.
    if (vp && explicit[1]?.name === 'XYZ' && typeof explicit[3] === 'number') {
      const [, y] = vp.convertToViewportPoint(0, explicit[3]);
      offset = Math.min(1, Math.max(0, y / vp.height));
    }
    return { page, offset };
  }

  async function goToDestination(dest) {
    try {
      const target = await resolveDestination(dest);
      if (target) { scrollToPage(target.page, target.offset, true); }
    } catch (e) {
      console.error('Could not resolve destination', dest, e);
    }
  }

  async function renderPage(i) {
    if (!doc || renderedScale[i] === scale) { return; }
    if (renderTasks[i] && renderTasks[i].scale === scale) { return; } // already in flight
    cancelRender(i);
    const current = doc;
    const state = { scale, task: null, textLayer: null };
    renderTasks[i] = state;
    const stale = () => renderTasks[i] !== state || doc !== current;

    try {
      const page = await current.getPage(i);
      if (stale()) { return; }
      const viewport = page.getViewport({ scale: state.scale });
      const wrap = wrappers[i];

      // Read the pixel ratio per render so moving between monitors stays sharp,
      // and cap the canvas size so high zoom cannot exhaust memory.
      let outputScale = window.devicePixelRatio || 1;
      const area = viewport.width * viewport.height;
      if (area * outputScale * outputScale > MAX_CANVAS_PIXELS) {
        outputScale = Math.sqrt(MAX_CANVAS_PIXELS / area);
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * outputScale);
      canvas.height = Math.floor(viewport.height * outputScale);
      // Fill the wrapper, so after a zoom the old canvas stretches until the re-render lands.
      canvas.style.width = '100%';
      canvas.style.height = '100%';

      const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;
      state.task = page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport, transform });
      await state.task.promise;
      if (stale()) { return; }

      // Selectable / searchable text layer.
      const textDiv = document.createElement('div');
      textDiv.className = 'textLayer';
      state.textLayer = new pdfjs.TextLayer({
        textContentSource: page.streamTextContent(),
        container: textDiv,
        viewport,
      });
      await state.textLayer.render();
      if (stale()) { return; }

      releaseCanvases(wrap);
      wrap.replaceChildren(canvas, textDiv);
      if (!painted) { painted = true; o.onFirstRender?.(); }
      await renderLinks(page, viewport, wrap);
      if (stale()) { return; }
      renderedScale[i] = state.scale;
    } catch (err) {
      if (!stale() && err?.name !== 'RenderingCancelledException') { console.error('Render failed', err); }
    } finally {
      if (renderTasks[i] === state) { renderTasks[i] = null; }
    }
  }

  /** Free canvas backing stores immediately (detached canvases are collected lazily). */
  function releaseCanvases(wrap) {
    for (const c of wrap.querySelectorAll('canvas')) { c.width = 0; c.height = 0; }
  }

  /** Drop a far-away page's canvas and text layer; it re-renders when it comes back. */
  function releasePage(i) {
    const wrap = wrappers[i];
    if (!wrap || (!renderedScale[i] && !renderTasks[i])) { return; }
    cancelRender(i);
    releaseCanvases(wrap);
    wrap.replaceChildren();
    renderedScale[i] = 0;
  }

  let renderObserver = null;
  let keepObserver = null;
  function observeVisibility() {
    renderObserver?.disconnect();
    keepObserver?.disconnect();
    renderObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) { renderPage(Number(entry.target.dataset.page)); }
      }
    }, { root: scrollEl, rootMargin: '600px 0px', threshold: 0 });
    // Pages several screens away are released so long documents stay light.
    keepObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) { releasePage(Number(entry.target.dataset.page)); }
      }
    }, { root: scrollEl, rootMargin: '300% 0px', threshold: 0 });
    for (let i = 1; i < wrappers.length; i++) {
      renderObserver.observe(wrappers[i]);
      keepObserver.observe(wrappers[i]);
    }
  }

  // The current page is the one covering a line 30% down the viewport.
  let scrollRaf = 0;
  scrollEl.addEventListener('scroll', () => {
    if (scrollRaf) { return; }
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      const y = scrollEl.scrollTop + scrollEl.clientHeight * 0.3;
      for (let i = 1; i < wrappers.length; i++) {
        if (wrappers[i].offsetTop + wrappers[i].offsetHeight > y) { setCurrentPage(i); break; }
      }
    });
  });

  function setCurrentPage(i) {
    currentPage = i;
    o.onPage?.(i);
  }

  function renderVisible() {
    const top = scrollEl.scrollTop, bottom = top + scrollEl.clientHeight;
    for (let i = 1; i < wrappers.length; i++) {
      const w = wrappers[i];
      if (w.offsetTop < bottom + 600 && w.offsetTop + w.offsetHeight > top - 600) { renderPage(i); }
    }
  }

  /** Fraction (0..1) of page i scrolled past the top of the viewport. */
  function pageOffsetRatio(i) {
    const w = wrappers[i];
    if (!w || !w.offsetHeight) { return 0; }
    return Math.min(1, Math.max(0, (scrollEl.scrollTop - w.offsetTop) / w.offsetHeight));
  }

  /** Scroll offset of a position in the document. */
  function positionTop({ page, offset }) {
    const w = wrappers[Math.min(wrappers.length - 1, Math.max(1, page))];
    return w ? w.offsetTop + (offset || 0) * w.offsetHeight : 0;
  }

  function scrollToPage(page, offset, smooth) {
    if (!doc) { return; }
    page = Math.min(doc.numPages, Math.max(1, page));
    scrollEl.scrollTo({ top: positionTop({ page, offset }), behavior: smooth ? 'smooth' : 'auto' });
    setCurrentPage(page);
    renderVisible();
  }

  /** Run a layout change while keeping the same spot of the document in view. */
  function keepPlace(change) {
    const place = { page: currentPage, offset: pageOffsetRatio(currentPage) };
    const atTop = scrollEl.scrollTop < 1;
    change();
    scrollEl.scrollTop = atTop ? 0 : positionTop(place);
  }

  function applyScale(s) {
    scale = Math.min(5, Math.max(0.2, s));
    renderedScale = renderedScale.map(() => 0);
    keepPlace(applyLayout);
    renderVisible();
  }

  function setScale(s, mode = null) {
    fitMode = mode;
    applyScale(s);
  }

  /** Scale that fits page 1 to the panel, or null while the panel has no size (hidden). */
  function fitScaleFor(mode) {
    const vp = viewports[1];
    if (!vp || scrollEl.clientWidth <= FIT_PADDING || scrollEl.clientHeight <= FIT_PADDING) { return null; }
    const w = (scrollEl.clientWidth - FIT_PADDING) / vp.width;
    return mode === 'page' ? Math.min(w, (scrollEl.clientHeight - FIT_PADDING) / vp.height) : w;
  }

  let resizeTimer = null;
  new ResizeObserver(() => {
    if (!doc || !fitMode) { return; }
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const target = fitMode && fitScaleFor(fitMode);
      if (target && Math.abs(target - scale) > 0.005) { setScale(target, fitMode); }
    }, 150);
  }).observe(scrollEl);

  // Re-render at the new resolution when the window moves to a display with another scale factor.
  (function watchPixelRatio() {
    const query = matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
    query.addEventListener('change', () => {
      renderedScale = renderedScale.map(() => 0);
      renderVisible();
      watchPixelRatio();
    }, { once: true });
  })();

  /** Bookmarks as a flat list: { title, level, page, offset }. */
  async function getOutline() {
    const current = doc;
    const out = [];
    const walk = async (items, level) => {
      for (const item of items ?? []) {
        const target = item.dest ? await resolveDestination(item.dest).catch(() => null) : null;
        if (doc !== current) { return; }
        if (target) { out.push({ title: item.title, level, ...target }); }
        await walk(item.items, level + 1);
      }
    };
    if (current) { await walk(await current.getOutline(), 0); }
    return doc === current ? out : [];
  }

  return {
    load,
    getOutline,
    scrollToPage,
    positionTop,
    pageOffsetRatio,
    zoomBy: (factor) => setScale(scale * factor),
    // While hidden the current scale is kept; the resize observer fits once the panel has a size.
    fit: (mode) => setScale(fitScaleFor(mode) || scale, mode),
    get loaded() { return !!doc; },
    get page() { return currentPage; },
    get pageCount() { return doc ? doc.numPages : 0; },
  };
}

/** Accept PDF bytes however the message channel delivered them. */
export function toBytes(data) {
  if (data instanceof Uint8Array) { return data; }
  if (data instanceof ArrayBuffer) { return new Uint8Array(data); }
  if (data && Array.isArray(data.data)) { return new Uint8Array(data.data); } // JSON-serialized Node Buffer
  return null;
}
