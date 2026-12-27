/**
 * Chrome side of PDF generation: loads rendered HTML in headless Chrome, renders
 * Mermaid, waits for assets, prints to PDF and writes the file atomically.
 *
 * Free of `vscode` imports so it can be exercised directly by tests.
 */

import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { pathToFileURL } from 'url';
import type { Page } from 'puppeteer-core';

import { withPage } from './browser';
import { PageFormat, PdfMargins, pageGeometry } from './page';

// ============================================
// Types
// ============================================

export interface HeaderFooterConfig {
  enabled?: boolean;
  template?: string;
}

export interface PdfOptions {
  format: PageFormat;
  margins: PdfMargins;
  landscape: boolean;
  scale: number;
  timeout: number;
  header: HeaderFooterConfig;
  footer: HeaderFooterConfig;
  mermaidTheme: string;
  /** Which way wide tables are fitted first: wrapping long strings or shrinking the font. */
  tables?: 'wrap' | 'shrink';
  /**
   * Add PDF bookmarks and accessibility tags (default true). Chrome needs the tags for
   * bookmarks; on very long documents they make exports slower and files larger.
   */
  bookmarks?: boolean;
}

export interface PdfResult {
  data: Uint8Array;
  /** Non-fatal problems (failed diagrams, missing images). */
  warnings: string[];
  /** Milliseconds spent per step, for the log. */
  timings: Record<string, number>;
}

/** Minimal cancellation token (structurally compatible with vscode.CancellationToken). */
export interface CancellationLike {
  readonly isCancellationRequested: boolean;
  onCancellationRequested(listener: () => void): { dispose(): void };
}

/** Thrown when the user cancels a conversion. */
export class ConversionCancelled extends Error {
  constructor() { super('Conversion cancelled'); }
}

/** Thrown when the target PDF cannot be replaced (typically open in another program). */
export class PdfLockedError extends Error {
  constructor(public readonly pdfPath: string, cause: unknown) {
    super(
      `${path.basename(pdfPath)} is open in another program or not writable ` +
      `(${cause instanceof Error ? cause.message : String(cause)}).`
    );
  }
}

// ============================================
// Header / Footer templates
// ============================================

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Translate a user template (with {title} {date} {pageNumber} {totalPages} {filePath}
 * tokens) into the HTML Chrome expects for header/footer, wrapped with sensible
 * styling and aligned with the page's left/right margins.
 */
function buildHeaderFooterTemplate(template: string, filePath: string, margins: PdfMargins): string {
  const html = template
    .replace(/\{title\}/g, '<span class="title"></span>')
    .replace(/\{date\}/g, '<span class="date"></span>')
    .replace(/\{pageNumber\}/g, '<span class="pageNumber"></span>')
    .replace(/\{totalPages\}/g, '<span class="totalPages"></span>')
    .replace(/\{filePath\}/g, escapeHtml(filePath));

  return `<div style="font-size:9px; width:100%; padding:0 ${escapeHtml(margins.right)} 0 ${escapeHtml(margins.left)}; color:#888; -webkit-print-color-adjust:exact;">${html}</div>`;
}

// ============================================
// PDF Conversion
// ============================================

/** Cap on how long to wait for slow remote images/fonts before printing anyway. */
const ASSET_WAIT_MS = 8000;

/** Render every Mermaid diagram individually so one bad diagram does not hide the others. */
async function renderMermaid(page: Page, extensionPath: string, theme: string): Promise<string[]> {
  const mermaidUrl = pathToFileURL(
    path.join(extensionPath, 'out', 'mermaid', 'mermaid.esm.min.mjs')
  ).href;
  // The in-page code is passed as a string: compilers targeting CommonJS rewrite a
  // dynamic import() inside a function into require(), which does not exist in the page.
  const script = `(async () => {
    const mod = await import(${JSON.stringify(mermaidUrl)});
    const mermaid = mod.default || mod;
    mermaid.initialize({ startOnLoad: false, theme: ${JSON.stringify(theme)}, securityLevel: 'strict', suppressErrorRendering: true });
    const failures = [];
    const nodes = Array.from(document.querySelectorAll('pre.mermaid'));
    for (let i = 0; i < nodes.length; i++) {
      try {
        await mermaid.run({ nodes: [nodes[i]] });
      } catch (e) {
        nodes[i].classList.add('mermaid-error');
        const first = (nodes[i].textContent || '').trim().split(String.fromCharCode(10))[0].slice(0, 60);
        failures.push('diagram ' + (i + 1) + ' (' + first + '): ' + (e && e.message ? e.message : e));
      }
    }
    // Mermaid leaves helper elements behind the content, which can add an empty page.
    document.querySelectorAll('body > .mermaidTooltip').forEach((el) => el.remove());
    return failures;
  })()`;
  try {
    return (await page.evaluate(script)) as string[];
  } catch (err) {
    return [`Mermaid could not be loaded: ${err instanceof Error ? err.message : String(err)}`];
  }
}

/**
 * Wait (bounded) for fonts and images so the PDF never captures half-loaded assets.
 * Returns a description of each image that is missing from the PDF.
 */
async function waitForAssets(page: Page): Promise<string[]> {
  return page.evaluate(async (capMs: number) => {
    const all = Array.from(document.images);
    // Chrome never loads off-screen lazy images here, so waiting for them would always time out.
    all.forEach((img) => { img.loading = 'eager'; });
    const images = all.map((img) =>
      img.complete ? Promise.resolve() : new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      })
    );
    await Promise.race([
      Promise.all([document.fonts.ready, ...images]),
      new Promise((resolve) => setTimeout(resolve, capMs)),
    ]);
    return all
      .filter((img) => img.getAttribute('src') && (!img.complete || !img.naturalWidth))
      // An SVG without dimensions reports no natural width although it is drawn.
      .filter((img) => !/\.svg([?#]|$)|^data:image\/svg/i.test(img.src) || !img.complete)
      .map((img) => `image ${img.complete ? 'not found' : 'did not load in time'}: ${img.src.slice(0, 150)}`);
  }, ASSET_WAIT_MS);
}

/** Fit wide and tall content to the page (shared with the live preview). */
async function fitToPage(page: Page, extensionPath: string, pageHeight: number, tables: string): Promise<void> {
  const url = pathToFileURL(path.join(extensionPath, 'out', 'webview', 'fit.mjs')).href;
  await page.evaluate(`(async () => {
    const { fitContent } = await import(${JSON.stringify(url)});
    fitContent(document.body, ${JSON.stringify({ pageHeight, tables })});
  })()`);
}

/** Write bytes via a temp file + rename so viewers never see a half-written PDF. */
export function writeFileAtomic(target: string, data: Uint8Array): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmp, data);
    try {
      fs.renameSync(tmp, target);
    } catch (err: any) {
      if (err?.code === 'EXDEV') {
        fs.copyFileSync(tmp, target);
      } else {
        throw err;
      }
    }
  } catch (err: any) {
    try { fs.unlinkSync(tmp); } catch { /* best effort */ }
    if (['EBUSY', 'EPERM', 'EACCES'].includes(err?.code)) {
      throw new PdfLockedError(target, err);
    }
    throw err;
  }
}

/**
 * Render an HTML string to PDF bytes via headless Chrome.
 * The HTML is written to a temporary file and loaded over file:// so that
 * mermaid's ES-module imports (and local images/media) resolve correctly.
 */
export async function renderHtmlToPdf(
  htmlContent: string,
  sourcePath: string,
  hasMermaid: boolean,
  extensionPath: string,
  opts: PdfOptions,
  token?: CancellationLike
): Promise<PdfResult> {
  const tmpHtml = path.join(os.tmpdir(), `md-to-pdf-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmpHtml, htmlContent, 'utf-8');

  const timings: Record<string, number> = {};
  let last = Date.now();
  const step = (name: string) => {
    const now = Date.now();
    timings[name] = now - last;
    last = now;
  };

  try {
    return await withPage(async (page) => {
      step('browser');
      const cancelSub = token?.onCancellationRequested(() => { page.close().catch(() => undefined); });
      const checkCancelled = () => {
        if (token?.isCancellationRequested) { throw new ConversionCancelled(); }
      };

      try {
        checkCancelled();
        // Apply the configured timeout to ALL operations (navigation, evaluate, and
        // crucially page.pdf), not just navigation. 0 disables the limit.
        page.setDefaultTimeout(opts.timeout);
        page.setDefaultNavigationTimeout(opts.timeout);

        // Lay the document out at the printable width so Mermaid, fitting and
        // anything width-dependent are measured as they will be printed.
        const geometry = pageGeometry(opts.format, opts.landscape, opts.margins, opts.scale);
        await page.setViewport({ width: Math.floor(geometry.contentWidth), height: 1000 });
        await page.emulateMediaType('print');

        await page.goto(pathToFileURL(tmpHtml).href, { waitUntil: 'domcontentloaded', timeout: opts.timeout });
        await page.evaluate((px: number) => {
          document.documentElement.style.setProperty('--page-height', `${px}px`);
        }, geometry.contentHeight);
        checkCancelled();
        step('load');

        const warnings = hasMermaid ? await renderMermaid(page, extensionPath, opts.mermaidTheme) : [];
        checkCancelled();
        if (hasMermaid) { step('diagrams'); }

        warnings.push(...await waitForAssets(page));
        step('images and fonts');
        await fitToPage(page, extensionPath, geometry.contentHeight, opts.tables ?? 'wrap');
        checkCancelled();
        step('layout');

        const headerEnabled = !!opts.header?.enabled;
        const footerEnabled = !!opts.footer?.enabled;
        const headerTemplate = headerEnabled
          ? buildHeaderFooterTemplate(opts.header.template || '<span class="title"></span>', sourcePath, opts.margins)
          : '<span></span>';
        const footerTemplate = footerEnabled
          ? buildHeaderFooterTemplate(opts.footer.template || '{pageNumber} / {totalPages}', sourcePath, opts.margins)
          : '<span></span>';

        const bookmarks = opts.bookmarks !== false;
        const data = await page.pdf({
          format: opts.format,
          landscape: opts.landscape,
          scale: opts.scale,
          margin: opts.margins,
          printBackground: true,
          displayHeaderFooter: headerEnabled || footerEnabled,
          headerTemplate,
          footerTemplate,
          preferCSSPageSize: false,
          timeout: opts.timeout,
          tagged: bookmarks,
          outline: bookmarks,
        });
        checkCancelled();
        step('print');

        return { data, warnings, timings };
      } catch (err) {
        if (token?.isCancellationRequested) { throw new ConversionCancelled(); }
        throw err;
      } finally {
        cancelSub?.dispose();
      }
    });
  } finally {
    try { fs.unlinkSync(tmpHtml); } catch { /* best effort */ }
  }
}

/** Render an HTML string to a PDF file. */
export async function convertHtmlToPdf(
  htmlContent: string,
  outputPath: string,
  sourcePath: string,
  hasMermaid: boolean,
  extensionPath: string,
  opts: PdfOptions,
  token?: CancellationLike
): Promise<PdfResult> {
  const result = await renderHtmlToPdf(htmlContent, sourcePath, hasMermaid, extensionPath, opts, token);
  writeFileAtomic(outputPath, result.data);
  return result;
}
