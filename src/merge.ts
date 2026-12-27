/**
 * Combine several Markdown files into one document, so page numbers, bookmarks
 * and links run through the whole PDF. Free of `vscode` imports for testing.
 */

import * as path from 'path';

import {
  buildCover,
  extractFrontMatter,
  extractFrontMatterTitle,
  escapeHtml,
  fileKey,
  Heading,
  renderMarkdownBody,
  RenderOptions,
  RenderResult,
  wrapHtmlDocument,
} from './markdown';
import { getStyles } from './styles';

export interface MergeSource {
  filePath: string;
  content: string;
}

export interface MergeOptions {
  title: string;
  /** Start with a linked list of the files and their main sections. */
  contentsPage: boolean;
}

/** File order people expect: `2-setup.md` before `10-faq.md`, and each folder's README/index first. */
export function compareNatural(a: string, b: string): number {
  const split = (p: string) => p.split(/[\\/]/);
  const pa = split(a), pb = split(b);
  const collate = (x: string, y: string) => x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' });
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const lastA = i === pa.length - 1, lastB = i === pb.length - 1;
    // Files of a folder come before its subfolders.
    if (lastA !== lastB) { return lastA ? -1 : 1; }
    if (lastA) {
      const isIntro = (name: string) => /^(readme|index)\.(md|markdown)$/i.test(name);
      if (isIntro(pa[i]) !== isIntro(pb[i])) { return isIntro(pa[i]) ? -1 : 1; }
    }
    const order = collate(pa[i], pb[i]);
    if (order) { return order; }
  }
  return pa.length - pb.length;
}

function contentsHtml(entries: { title: string; prefix: string; sections: Heading[] }[]): string {
  const link = (id: string, text: string) => `<a href="#${escapeHtml(id)}">${escapeHtml(text)}</a>`;
  const items = entries.map(({ title, prefix, sections }) => {
    const nested = sections.map((h) => `<li>${link(h.id, h.text)}</li>`).join('');
    return `<li>${link(prefix, title)}${nested ? `<ul>${nested}</ul>` : ''}</li>`;
  });
  return `<nav class="merged-contents"><h1>Contents</h1><ul>${items.join('')}</ul></nav>\n`;
}

/**
 * Render `sources`, in order, as one standalone HTML document.
 * `optionsFor` supplies each file's render options (its own folder for images).
 */
export function renderMergedHtml(
  sources: MergeSource[],
  optionsFor: (filePath: string) => RenderOptions,
  merge: MergeOptions,
  scriptSrc?: string
): RenderResult {
  if (!sources.length) { throw new Error('No Markdown files to merge.'); }
  const prefixes = sources.map((_, i) => `doc${i + 1}-`);
  const linkTargets = new Map(sources.map((s, i) => [fileKey(s.filePath), prefixes[i]]));

  let hasMermaid = false;
  const headings: Heading[] = [];
  const entries: Parameters<typeof contentsHtml>[0] = [];
  const sections = sources.map(({ filePath, content }, i) => {
    const body = renderMarkdownBody(content, {
      ...optionsFor(filePath),
      cover: false,
      idPrefix: prefixes[i],
      linkTargets,
    });
    hasMermaid ||= body.hasMermaid;
    headings.push(...body.headings);

    const first = body.headings[0]?.level === 1 ? body.headings[0] : undefined;
    entries.push({
      title: extractFrontMatterTitle(content) ?? first?.text ?? path.basename(filePath, path.extname(filePath)),
      prefix: prefixes[i],
      sections: body.headings.filter((h) => h.level === 2 && h.text),
    });
    return `<section class="merged-doc" id="${prefixes[i]}">\n${body.content}\n</section>`;
  });

  const opts = optionsFor(sources[0].filePath);
  const cover = opts.cover
    ? buildCover({ ...extractFrontMatter(sources[0].content), title: merge.title }, merge.title)
    : '';
  const styles = getStyles(opts);
  const contents = merge.contentsPage ? contentsHtml(entries) : '';
  return {
    html: wrapHtmlDocument(cover + contents + sections.join('\n'), styles, merge.title, opts.theme, scriptSrc),
    hasMermaid,
    title: merge.title,
    headings,
  };
}
