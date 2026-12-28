/**
 * End-to-end smoke test: renders examples/feature-showcase.md to a real PDF with
 * headless Chrome through the same code the extension uses (out/pdf.js), then
 * inspects the result with pdf.js. Skipped when no local Chrome/Edge is found.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const md = require(path.join(root, 'out', 'markdown.js'));
const pdf = require(path.join(root, 'out', 'pdf.js'));
const browser = require(path.join(root, 'out', 'browser.js'));
const { DEFAULT_MARGINS } = require(path.join(root, 'out', 'page.js'));

const chrome = browser.findChrome();
const skip = !chrome ? 'no Chrome/Edge found' : !fs.existsSync(path.join(root, 'out', 'mermaid')) ? 'run copy-assets first' : false;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'md-to-pdf-smoke-'));
const showcase = path.join(root, 'examples', 'feature-showcase.md');

after(async () => {
  await browser.closeBrowser();
});

function renderOptions(theme) {
  return {
    extensionPath: root,
    basePath: path.dirname(showcase),
    theme,
    fonts: {},
    customCss: '',
    math: true,
    mermaid: true,
    toc: true,
    emoji: true,
    alerts: true,
    extraSyntax: true,
    footnotes: true,
    embedImages: true,
    linkRenderUrls: false,
    codeWrap: true,
    tablesWide: 'wrap',
    expandDetails: true,
  };
}

const pdfOptions = (theme) => ({
  format: 'A4',
  margins: DEFAULT_MARGINS,
  landscape: false,
  scale: 1,
  timeout: 120000,
  header: { enabled: false },
  footer: { enabled: true, template: '{pageNumber} / {totalPages}' },
  mermaidTheme: theme === 'github-dark' ? 'dark' : 'default',
});

async function convert(theme, extra = '') {
  const source = fs.readFileSync(showcase, 'utf-8') + extra;
  const { html, hasMermaid } = md.renderMarkdownToHtml(source, 'showcase', renderOptions(theme), 'file:');
  const out = path.join(tmp, `showcase-${theme}.pdf`);
  const { warnings } = await pdf.convertHtmlToPdf(html, out, showcase, hasMermaid, root, pdfOptions(theme));
  return { out, warnings, hasMermaid };
}

async function openPdf(file) {
  const pdfjs = await import(pathToFileURL(path.join(root, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs')).href);
  return pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
}

/**
 * A page's text as a reader sees it. Chrome splits some fonts (such as the macOS
 * system font) into several, so a word can arrive in pieces; real spaces are items too.
 */
const textOf = (items) => items.map((it) => it.str + (it.hasEOL ? ' ' : '')).join('').replace(/\s+/g, ' ').trim();

test('feature showcase converts to a valid PDF with working diagrams and links', { skip, timeout: 180000 }, async () => {
  // Two conversions at once must share one browser launch (no leaked Chrome).
  const [light, dark] = await Promise.all([
    convert('github-light', '\n\n<script>document.body.innerHTML = "INJECTED"</script>\n'),
    convert('github-dark'),
  ]);

  for (const result of [light, dark]) {
    assert.ok(result.hasMermaid, 'showcase contains Mermaid');
    assert.deepEqual(result.warnings, [], 'no Mermaid failures');
    const bytes = fs.readFileSync(result.out);
    assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
    assert.equal(fs.readdirSync(tmp).filter((f) => f.endsWith('.tmp')).length, 0, 'no temp files left behind');
  }

  const doc = await openPdf(light.out);
  assert.ok(doc.numPages >= 2, `expected several pages, got ${doc.numPages}`);

  let text = '';
  let internalLinks = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    text += textOf((await page.getTextContent()).items) + '\n';
    internalLinks += (await page.getAnnotations()).filter((a) => a.subtype === 'Link' && a.dest).length;
  }
  assert.match(text, /Feature Showcase/);
  assert.doesNotMatch(text, /INJECTED/, 'scripts embedded in Markdown must not run');
  assert.doesNotMatch(text, /graph (TD|LR)/, 'Mermaid source should be replaced by a diagram');
  assert.match(text, /1 \/ \d+/, 'footer page numbers');
  assert.ok(internalLinks > 0, 'TOC / anchor links become internal PDF links');
});

test('dark theme paints the page margins', { skip, timeout: 120000 }, async (t) => {
  let createCanvas;
  try {
    ({ createCanvas } = require('@napi-rs/canvas'));
  } catch {
    t.skip('@napi-rs/canvas not installed');
    return;
  }
  const { out } = await convert('github-dark');
  const doc = await openPdf(out);
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 0.5 });
  const canvas = createCanvas(viewport.width, viewport.height);
  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, canvas, viewport }).promise;
  const [r, g, b] = ctx.getImageData(2, 2, 1, 1).data;
  assert.ok(r < 40 && g < 40 && b < 40, `margin pixel should be dark, got ${r},${g},${b}`);
});

/** Convert Markdown and describe each page: its text and the extent of what is drawn. */
async function layout(name, source, { render = {}, options = {} } = {}) {
  const { html, hasMermaid } = md.renderMarkdownToHtml(source, name, { ...renderOptions('github-light'), ...render }, 'file:');
  const out = path.join(tmp, `${name}.pdf`);
  const started = Date.now();
  const result = await pdf.convertHtmlToPdf(html, out, showcase, hasMermaid, root,
    { ...pdfOptions('github-light'), footer: { enabled: false }, ...options });
  const ms = Date.now() - started;
  const doc = await openPdf(out);
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const { width, height } = page.getViewport({ scale: 1 });
    const content = (await page.getTextContent()).items;
    const items = content.filter((it) => it.str.trim());
    pages.push({
      width, height, items,
      text: textOf(content),
      right: Math.max(0, ...items.map((it) => it.transform[4] + it.width)),
    });
  }
  return { doc, pages, ms, ...result };
}

const columns = (n, cell) => {
  const row = (f) => `| ${Array.from({ length: n }, (_, i) => f(i)).join(' | ')} |`;
  return [row((i) => `Col${i + 1}`), row(() => '---'), row((i) => cell(i)), row((i) => cell(i))].join('\n');
};

test('wide tables never run off the page, in either mode', { skip, timeout: 180000 }, async () => {
  const long = 'https://example.com/' + 'segment/'.repeat(20);
  const source = [12, 30, 45].map((n) => `## ${n}\n\n${columns(n, (i) => String(100000 + i))}`).join('\n\n') +
    `\n\n## Long\n\n${columns(4, () => long)}\n\nBody text of normal size.`;
  for (const tablesWide of ['wrap', 'shrink']) {
    const { pages } = await layout(`wide-${tablesWide}`, source, {
      render: { fonts: { body: 'Arial' } }, // how much fits depends on the font, so use the same one everywhere
      options: { tables: tablesWide },
    });
    const margin = 15 * 72 / 25.4;
    for (const page of pages) {
      assert.ok(page.right <= page.width - margin + 1, `${tablesWide}: text ends at ${page.right} of ${page.width}`);
    }
    const all = pages.map((p) => p.text).join(' ');
    assert.match(all.replace(/\s/g, ''), /Col45/, 'last column is present');
    assert.match(all, /\b100029\b/, 'numbers are not split in a 30-column table');
    // Chrome shrinks the whole document when anything overflows.
    assert.match(all, /Body text of normal size\.$/);
    const body = pages.at(-1).items.at(-1);
    assert.ok(Math.abs(body.transform[0] - 14 * 0.75) < 0.1, `body text keeps its size, got ${body.transform[0]}`);
  }
});

test('oversized content adds no empty pages and does not cover other text', { skip, timeout: 180000 }, async () => {
  const steps = Array.from({ length: 25 }, (_, i) => `  S${i}[Step ${i}] --> S${i + 1}[Step ${i + 1}]`).join('\n');
  const quote = Array.from({ length: 30 }, (_, i) => `> Quote ${i}. ${'word '.repeat(60)}`).join('\n>\n');
  const { pages } = await layout('oversized',
    `# Start\n\nintro\n\n${quote}\n\n## Diagram\n\n\`\`\`mermaid\nflowchart TD\n${steps}\n\`\`\`\n\n## After\n\nend\n\n<!-- pagebreak -->\n`);
  pages.forEach((p, i) => assert.ok(p.text.trim(), `page ${i + 1} of ${pages.length} is not empty`));
  assert.match(pages[0].text, /Quote 0/, 'a long quote starts right below the text before it');
  const diagram = pages.filter((p) => /Step/.test(p.text));
  assert.equal(diagram.length, 1, 'the diagram stays on one page');
  assert.match(diagram[0].text, /Diagram.*Step 0.*Step 25/s, 'together with its heading');
});

test('lazy images are printed and do not stall the export', { skip, timeout: 60000 }, async () => {
  const image = pathToFileURL(path.join(root, 'images', 'preview.png')).href;
  const { ms, warnings } = await layout('lazy', `${'para\n\n'.repeat(150)}<img loading="lazy" src="${image}" width="300">`);
  assert.deepEqual(warnings, []);
  assert.ok(ms < 7000, `took ${ms}ms`);
});

test('missing images are reported', { skip, timeout: 60000 }, async () => {
  const { warnings } = await layout('missing', '![x](does-not-exist.png)');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /image not found: .*does-not-exist\.png/);
});

test('headings at the top of a page keep a single bookmark title', { skip, timeout: 60000 }, async () => {
  const source = Array.from({ length: 40 }, (_, i) => `## Section ${i}\n\nparagraph\n`).join('\n') + '\n<!-- pagebreak -->\n\n# Last';
  const titles = (await (await layout('titles', source)).doc.getOutline()).map((o) => o.title);
  assert.deepEqual(titles, [...Array.from({ length: 40 }, (_, i) => `Section ${i}`), 'Last']);
});

test('bookmarks follow the headings and can be turned off', { skip, timeout: 60000 }, async () => {
  const source = '# One\n\n## Two\n\ntext\n\n# Three';
  const outline = await (await layout('bookmarks', source)).doc.getOutline();
  assert.deepEqual(outline.map((o) => [o.title, o.items.map((c) => c.title)]), [['One', ['Two']], ['Three', []]]);
  assert.equal(await (await layout('no-bookmarks', source, { options: { bookmarks: false } })).doc.getOutline(), null);
});

test('cover page and merged files each start on their own page', { skip, timeout: 60000 }, async () => {
  const merge = require(path.join(root, 'out', 'merge.js'));
  const { html } = merge.renderMergedHtml(
    [{ filePath: path.join(tmp, 'a.md'), content: '# Alpha\n\n[to beta](b.md)' }, { filePath: path.join(tmp, 'b.md'), content: '# Beta' }],
    (f) => ({ ...renderOptions('github-light'), basePath: path.dirname(f), cover: true }),
    { title: 'My Book', contentsPage: true }, 'file:');
  const out = path.join(tmp, 'merged.pdf');
  await pdf.convertHtmlToPdf(html, out, out, false, root, { ...pdfOptions('github-light'), footer: { enabled: false } });
  const doc = await openPdf(out);
  const texts = [];
  for (let i = 1; i <= doc.numPages; i++) {
    texts.push(textOf((await (await doc.getPage(i)).getTextContent()).items));
  }
  assert.equal(doc.numPages, 4, texts.join(' / '));
  assert.match(texts[0], /^My Book/);
  assert.match(texts[1], /^Contents.*Alpha.*Beta/);
  assert.match(texts[2], /^Alpha/);
  assert.match(texts[3], /^Beta/);
  const link = (await (await doc.getPage(3)).getAnnotations()).find((a) => a.dest);
  const dest = typeof link.dest === 'string' ? await doc.getDestination(link.dest) : link.dest;
  assert.equal(await doc.getPageIndex(dest[0]), 3, 'a link between files jumps to the other file');
});

test('a page break at the very end of a full page adds no blank page', { skip, timeout: 120000 }, async () => {
  const { pageGeometry } = require(path.join(root, 'out', 'page.js'));
  const page = Math.floor(pageGeometry('A4', false, DEFAULT_MARGINS).contentHeight);
  for (const theme of ['github-light', 'compact']) {
    // Every section fills one page, ending a little closer to the page edge than the last.
    const sections = [];
    for (let gap = 40; gap >= 2; gap -= 2) {
      sections.push(`<div style="height:${page - gap - 40}px"></div>\n\n<p style="height:40px">End ${gap}</p>`);
    }
    const source = `${sections.join('\n\n<!-- pagebreak -->\n\n')}\n`;
    const { html } = md.renderMarkdownToHtml(source, 'breaks', renderOptions(theme), 'file:');
    const out = path.join(tmp, `breaks-${theme}.pdf`);
    await pdf.convertHtmlToPdf(html, out, showcase, false, root, pdfOptions(theme));
    const doc = await openPdf(out);
    assert.equal(doc.numPages, sections.length, theme);
  }
});
