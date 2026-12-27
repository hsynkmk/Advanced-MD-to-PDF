/** Helpers for building webview pages. Free of `vscode` imports so pages can be tested in a browser. */

import { randomBytes } from 'crypto';
import { escapeHtml } from './markdown';

export function getNonce(): string {
  return randomBytes(24).toString('base64').replace(/[^A-Za-z0-9]/g, '');
}

/** URLs of bundled assets as the webview must request them. */
export interface WebviewAssets {
  cspSource: string;
  /** Maps a path below `out/` to a URL. */
  url: (path: string) => string;
}

/** What the pdf.js view needs, passed to the page as JSON. */
export function pdfjsConfig(assets: WebviewAssets) {
  return {
    pdfjs: assets.url('pdfjs/pdf.min.mjs'),
    pdfWorker: assets.url('pdfjs/pdf.worker.min.mjs'),
    docOptions: {
      cMapUrl: `${assets.url('pdfjs/cmaps')}/`,
      cMapPacked: true,
      standardFontDataUrl: `${assets.url('pdfjs/standard_fonts')}/`,
      wasmUrl: `${assets.url('pdfjs/wasm')}/`,
      isEvalSupported: false,
    },
  };
}

/** Value for a double-quoted `data-config` attribute (safe for any path). */
export function configAttribute(value: unknown): string {
  return escapeHtml(JSON.stringify(value));
}
