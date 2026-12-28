/**
 * Runs the preview and viewer pages in a real browser, the way VS Code hosts them:
 * with its injected default styles, under a dark editor theme, and with the page's
 * own Content-Security-Policy. Skipped when no local Chrome/Edge is found.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'out');
const md = require(path.join(out, 'markdown.js'));
const pdf = require(path.join(out, 'pdf.js'));
const browser = require(path.join(out, 'browser.js'));
const { DEFAULT_MARGINS, pageGeometry } = require(path.join(out, 'page.js'));
const { buildPreviewHtml } = require(path.join(out, 'previewHtml.js'));
const { buildViewerHtml } = require(path.join(out, 'viewerHtml.js'));

const skip = !browser.findChrome() ? 'no Chrome/Edge found' : false;

// Copied from VS Code 1.151 (webview/browser/pre/index.html), with "Dark Modern" colours.
const VSCODE_STYLES = `
:root { --vscode-editor-background: #1f1f1f; --vscode-editor-foreground: #cccccc; --vscode-foreground: #cccccc;
  --vscode-textPreformat-foreground: #d0d0d0; --vscode-textPreformat-background: #3c3c3c;
  --vscode-textBlockQuote-background: #2b2b2b; --vscode-textBlockQuote-border: #616161; --vscode-textLink-foreground: #4daafc;
  --vscode-keybindingLabel-background: #8080802b; --vscode-keybindingLabel-foreground: #cccccc;
  --vscode-editorWidget-background: #202020; --vscode-font-family: "Segoe UI"; --vscode-font-weight: normal; --vscode-font-size: 13px;
  --vscode-button-background: #0078d4; --vscode-button-foreground: #ffffff; --vscode-button-secondaryBackground: #313131; --vscode-button-secondaryForeground: #cccccc; }
@layer vscode-default {
  body { background-color: transparent; color: var(--vscode-editor-foreground); font-family: var(--vscode-font-family);
    font-weight: var(--vscode-font-weight); font-size: var(--vscode-font-size); margin: 0; padding: 0 20px; }
  img, video { max-width: 100%; max-height: 100%; }
  a { color: var(--vscode-textLink-foreground); }
  a code { color: var(--vscode-textPreformat-foreground); text-decoration: underline; }
  code { font-family: monospace; color: var(--vscode-textPreformat-foreground); background-color: var(--vscode-textPreformat-background); padding: 1px 3px; border-radius: 4px; }
  pre code { background-color: transparent; padding: 0; }
  blockquote { background: var(--vscode-textBlockQuote-background); border-color: var(--vscode-textBlockQuote-border); }
  kbd { background-color: var(--vscode-keybindingLabel-background); color: var(--vscode-keybindingLabel-foreground); }
}`;

const MIME = { '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
let server, origin;
const pages = {};

before(async () => {
  server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (pages[name]) { res.setHeader('Content-Type', 'text/html'); res.end(pages[name]()); return; }
    const file = path.join(out, name);
    if (!file.startsWith(out) || !fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', MIME[path.extname(file)] ?? 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const assets = { cspSource: origin, url: (p) => `${origin}/${p}` };
  const host = (html) => html.replace('<head>', () => `<head><style>${VSCODE_STYLES}</style>`);
  pages['/preview'] = () => host(buildPreviewHtml(assets));
  pages['/viewer'] = () => host(buildViewerHtml(assets));
});

after(async () => {
  server?.close();
  await browser.closeBrowser();
});

const options = (theme = 'github-light') => ({
  extensionPath: root, basePath: path.join(root, 'examples'), theme, fonts: {}, customCss: '',
  math: true, mermaid: true, toc: true, emoji: true, alerts: true, extraSyntax: true, footnotes: true,
  embedImages: true, linkRenderUrls: false, codeWrap: true, tablesWide: 'wrap', expandDetails: true,
});

function updateMessage(source, theme = 'github-light', extra = {}) {
  const g = pageGeometry('A4', false, DEFAULT_MARGINS, 1);
  const { content, styles, hasMermaid } = md.renderMarkdownBody(source, {
    ...options(theme), sourceLines: true, assetMode: 'webview', toAssetUri: (p) => `${origin}/katex/${path.basename(p)}`,
  });
  const margin = 15 * 96 / 25.4;
  return {
    type: 'update', content, styles, bodyClass: `theme-${theme}`, hasMermaid, mermaidTheme: 'default',
    resetScroll: false, mode: 'fast', tables: 'wrap', lineCount: source.split('\n').length, scrollSync: true,
    toolbar: { theme, format: 'A4', landscape: false },
    page: { width: g.pageWidth, contentWidth: g.contentWidth, contentHeight: g.contentHeight, scale: 1,
      margins: { top: margin, right: margin, bottom: margin, left: margin } },
    state: {}, ...extra,
  };
}

async function open(page, name) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.location().url ?? '')) { errors.push(m.text()); } });
  await page.evaluateOnNewDocument(() => {
    window.posted = [];
    window.acquireVsCodeApi = () => ({ postMessage: (m) => window.posted.push(m), setState: () => {} });
  });
  await page.setViewport({ width: 1000, height: 800 });
  await page.goto(`${origin}/${name}`);
  await page.waitForFunction(() => window.posted.some((m) => m.type === 'ready'));
  return errors;
}

const post = (page, message) => page.evaluate((m) => window.postMessage(m, '*'), message);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Post a PDF as bytes; page.evaluate can only pass JSON. */
const postPdf = (page, data, message) => page.evaluate(({ base64, message }) => {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  window.postMessage({ ...message, data: bytes }, '*');
}, { base64: Buffer.from(data).toString('base64'), message });

async function simplePdf(source) {
  const { html } = md.renderMarkdownToHtml(source, 'x', options(), 'file:');
  const { data } = await pdf.renderHtmlToPdf(html, 'x.md', false, root,
    { format: 'A4', margins: DEFAULT_MARGINS, landscape: false, scale: 1, timeout: 60000, header: {}, footer: {}, mermaidTheme: 'default' });
  return data;
}

const showcase = () => fs.readFileSync(path.join(root, 'examples', 'feature-showcase.md'), 'utf-8');

test('preview: nothing takes its colours from a dark editor theme', { skip, timeout: 60000 }, async () => {
  await browser.withPage(async (page) => {
    const errors = await open(page, 'preview');
    await post(page, updateMessage('> quote with `code`\n\n`inline` [`link`](https://x.y) <kbd>K</kbd>\n\n```\nplain\n```\n\n```js\nlet a = 1;\n```\n\n- [ ] task\n'));
    await page.waitForSelector('#content blockquote');
    const found = await page.evaluate(() => {
      const css = (sel) => { const c = getComputedStyle(document.querySelector('#content ' + sel)); return { color: c.color, bg: c.backgroundColor, scheme: c.colorScheme }; };
      return { quote: css('blockquote'), inline: css('p > code'), plain: css('pre code'), kbd: css('kbd'), link: css('a code'), box: css('input') };
    });
    assert.equal(found.quote.bg, 'rgba(0, 0, 0, 0)');
    assert.equal(found.inline.color, 'rgb(36, 41, 47)');
    assert.equal(found.inline.bg, 'rgba(175, 184, 193, 0.2)');
    assert.equal(found.plain.color, 'rgb(36, 41, 47)');
    assert.equal(found.kbd.color, 'rgb(36, 41, 47)');
    assert.equal(found.link.color, 'rgb(9, 105, 218)');
    assert.equal(found.box.scheme, 'light');
    assert.deepEqual(errors, []);
  });
});

test('preview: renders the showcase with page guides, and reuses diagrams while typing', { skip, timeout: 60000 }, async () => {
  await browser.withPage(async (page) => {
    const errors = await open(page, 'preview');
    await post(page, updateMessage(showcase()));
    await page.waitForFunction(() => document.querySelectorAll('#content .mermaid svg').length === 3);
    await page.waitForFunction(() => document.querySelectorAll('.page-guide').length >= 3);
    // The next keystroke: diagrams must be there immediately, without flicker.
    const count = await page.evaluate((m) => new Promise((resolve) => {
      window.addEventListener('message', () => resolve(document.querySelectorAll('#content .mermaid svg').length), { once: true });
      window.postMessage(m, '*');
    }), updateMessage(showcase() + '\nmore'));
    assert.equal(count, 3);
    assert.deepEqual(errors, []);
  });
});

test('preview: diagram labels are not cut off when the page is zoomed to a narrow panel', { skip, timeout: 60000 }, async () => {
  await browser.withPage(async (page) => {
    await open(page, 'preview');
    await page.setViewport({ width: 480, height: 800 });
    await post(page, updateMessage('```mermaid\nflowchart LR\n  A[Markdown document] --> B{Pipeline}\n```'));
    await page.waitForSelector('#content .mermaid foreignObject');
    const cut = await page.$$eval('#content .mermaid foreignObject', (els) => els
      .filter((el) => el.textContent.trim())
      .filter((el) => el.firstElementChild.getBoundingClientRect().width > el.getBoundingClientRect().width + 1)
      .map((el) => el.textContent));
    assert.deepEqual(cut, []);
  });
});

test('viewer and preview: the pdf.js worker never requests files itself', { skip, timeout: 60000 }, async () => {
  // In VS Code such a request hangs for 30 seconds (seen as "the PDF opens far too late").
  await browser.withPage(async (page) => {
    const workerRequests = [];
    page.on('workercreated', (worker) => {
      worker.client?.send('Network.enable').catch(() => undefined);
      worker.client?.on('Network.requestWillBeSent', (e) => workerRequests.push(e.request.url));
    });
    const workers = [];
    page.on('workercreated', (worker) => workers.push(worker.url()));
    await open(page, 'viewer');
    await postPdf(page, await simplePdf('# One'), { type: 'load', keepPosition: false });
    await page.waitForFunction(() => window.posted.some((m) => m.type === 'shown'));
    assert.equal(workers.length, 1);
    assert.match(workers[0], /^blob:/);
    assert.deepEqual(workerRequests.filter((u) => u.startsWith('http')), []);
  });
});

test('preview: a broken diagram shows its error in place', { skip, timeout: 60000 }, async () => {
  await browser.withPage(async (page) => {
    await open(page, 'preview');
    await post(page, updateMessage('```mermaid\nflowchart LR\n A --> \n```\n\n```mermaid\nflowchart LR\n A --> B\n```'));
    await page.waitForSelector('#content .mermaid svg');
    await page.waitForSelector('#content .mermaid-error');
    assert.match(await page.$eval('.mermaid-error', (el) => el.textContent), /Diagram error:/);
  });
});

test('preview: scrolls with the editor in both directions', { skip, timeout: 60000 }, async () => {
  await browser.withPage(async (page) => {
    await open(page, 'preview');
    const source = '# Top\n\n' + Array.from({ length: 60 }, (_, i) => `## Section ${i}\n\nparagraph ${i}\n`).join('\n');
    const lineOf = (i) => source.split('\n').indexOf(`## Section ${i}`);
    await post(page, updateMessage(source));
    await page.waitForSelector('#section-59');

    await post(page, { type: 'scrollTo', line: lineOf(30) });
    const offset = () => page.evaluate(() => document.querySelector('#section-30').getBoundingClientRect().top - document.querySelector('#scroll').getBoundingClientRect().top);
    await page.waitForFunction(() => document.querySelector('#scroll').scrollTop > 0);
    assert.ok(Math.abs(await offset()) < 3, `section 30 is at the top (off by ${await offset()}px)`);

    await pause(400);
    assert.equal(await page.evaluate(() => window.posted.filter((m) => m.type === 'scrolled').length), 0, 'no echo');
    await page.evaluate(() => {
      const scroll = document.querySelector('#scroll');
      scroll.scrollTop += document.querySelector('#section-45').getBoundingClientRect().top - scroll.getBoundingClientRect().top;
    });
    await page.waitForFunction(() => window.posted.some((m) => m.type === 'scrolled'));
    const line = await page.evaluate(() => window.posted.filter((m) => m.type === 'scrolled').pop().line);
    assert.ok(Math.abs(line - lineOf(45)) < 1, `reported line ${line}, expected ${lineOf(45)}`);

    await page.evaluate(() => document.querySelector('#section-45').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    assert.equal(await page.evaluate(() => window.posted.find((m) => m.type === 'revealLine').line), lineOf(45));
  });
});

test('preview: exact pages show the PDF and follow the editor by heading', { skip, timeout: 60000 }, async () => {
  const source = '# Top\n\n' + Array.from({ length: 60 }, (_, i) => `## Section ${i}\n\nparagraph ${i}\n`).join('\n');
  const { html, headings } = md.renderMarkdownToHtml(source, 'x', options(), 'file:');
  const { data } = await pdf.renderHtmlToPdf(html, 'x.md', false, root,
    { format: 'A4', margins: DEFAULT_MARGINS, landscape: false, scale: 1, timeout: 60000, header: {}, footer: {}, mermaidTheme: 'default' });
  await browser.withPage(async (page) => {
    const errors = await open(page, 'preview');
    await post(page, updateMessage(source, 'github-light', { mode: 'exact' }));
    await postPdf(page, data, { type: 'pdf', headings });
    await page.waitForSelector('#pdfPages .page-wrap canvas');
    const count = await page.$$eval('#pdfPages .page-wrap', (els) => els.length);
    assert.match(await page.$eval('#status', (el) => el.textContent), new RegExp(`^${count} pages$`));
    await pause(300);
    await post(page, { type: 'scrollTo', line: source.split('\n').indexOf('## Section 40') });
    await page.waitForFunction(() => {
      const top = document.querySelector('#pdfScroll').getBoundingClientRect().top;
      // Some fonts split a word over several elements, so look for where the heading starts.
      const spans = [...document.querySelectorAll('.textLayer span')];
      const span = spans.find((el, i) => el.textContent.trim() &&
        spans.slice(i, i + 20).map((s) => s.textContent).join('').startsWith('Section 40'));
      return span && Math.abs(span.getBoundingClientRect().top - top) < 25;
    }, { timeout: 10000 });
    assert.deepEqual(errors, []);
  });
});

test('viewer: waits while generating, shows the PDF, and lists bookmarks', { skip, timeout: 60000 }, async () => {
  const { html } = md.renderMarkdownToHtml('# One\n\ntext\n\n<!-- pagebreak -->\n\n## Two\n\ntext', 'x', options(), 'file:');
  const { data } = await pdf.renderHtmlToPdf(html, 'x.md', false, root,
    { format: 'A4', margins: DEFAULT_MARGINS, landscape: false, scale: 1, timeout: 60000, header: {}, footer: {}, mermaidTheme: 'default' });
  await browser.withPage(async (page) => {
    const errors = await open(page, 'viewer');
    await post(page, { type: 'generating', value: true });
    await page.waitForFunction(() => document.querySelector('#loadingText').textContent.startsWith('Generating'));
    await postPdf(page, data, { type: 'load', keepPosition: false });
    await page.waitForFunction(() => window.posted.some((m) => m.type === 'shown'));
    await page.waitForSelector('#toggleOutline:not([disabled])');
    await page.click('#toggleOutline');
    assert.deepEqual(await page.$$eval('.outline-item', (els) => els.map((el) => el.textContent)), ['One', 'Two']);
    await page.evaluate(() => document.querySelectorAll('.outline-item')[1].click());
    await page.waitForFunction(() => document.querySelector('#pageNum').value === '2');
    assert.equal(await page.$eval('#pageCount', (el) => el.textContent), '2');
    assert.deepEqual(errors, []);
  });
});
