/** Page shell of the built-in PDF viewer; behaviour lives in src/webview/viewer.mjs. */

import { escapeHtml } from './markdown';
import { configAttribute, getNonce, pdfjsConfig, WebviewAssets } from './webviewHtml';

export function buildViewerHtml(assets: WebviewAssets): string {
  const nonce = getNonce();
  const { cspSource } = assets;
  const url = (p: string) => escapeHtml(assets.url(p));

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} blob: data:; style-src ${cspSource} 'unsafe-inline'; script-src ${cspSource} 'nonce-${nonce}' 'wasm-unsafe-eval'; worker-src ${cspSource} blob:; connect-src ${cspSource} blob: data:; font-src ${cspSource} blob: data:;">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${url('pdfjs/pdf_viewer.css')}">
  <link rel="stylesheet" href="${url('webview/pdfView.css')}">
  <title>PDF Viewer</title>
  <style>
    [hidden] { display: none !important; }
    html, body { height: 100%; margin: 0; padding: 0; }
    body { display: flex; flex-direction: column; background: #525659; }
    #toolbar {
      flex: 0 0 auto; display: flex; align-items: center; gap: 6px;
      padding: 6px 10px; color: var(--vscode-foreground, #ddd);
      background: var(--vscode-editorWidget-background, #333);
      border-bottom: 1px solid var(--vscode-widget-border, rgba(0,0,0,0.4));
      font-family: var(--vscode-font-family, sans-serif); font-size: 12px;
      flex-wrap: wrap;
    }
    #toolbar button {
      background: var(--vscode-button-secondaryBackground, rgba(128,128,128,0.2));
      color: var(--vscode-button-secondaryForeground, inherit);
      border: 1px solid var(--vscode-button-border, transparent); border-radius: 4px;
      padding: 3px 8px; cursor: pointer; font-size: 12px;
    }
    #toolbar button:hover { background: var(--vscode-button-secondaryHoverBackground, rgba(128,128,128,0.35)); }
    #toolbar button:disabled { opacity: 0.5; cursor: default; }
    #toolbar button[aria-pressed="true"] { outline: 1px solid var(--vscode-focusBorder, #3794ff); }
    #toolbar input { width: 42px; text-align: center; background: var(--vscode-input-background, #222);
      color: var(--vscode-input-foreground, inherit); border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.4));
      border-radius: 4px; padding: 2px; }
    #toolbar .sep { width: 1px; height: 18px; background: rgba(128,128,128,0.4); margin: 0 4px; }
    #toolbar .spacer { flex: 1 1 auto; }
    #zoomLevel { min-width: 44px; text-align: center; }
    #main { flex: 1 1 auto; display: flex; min-height: 0; }
    #outline {
      flex: 0 0 240px; overflow: auto; padding: 8px 0;
      background: var(--vscode-sideBar-background, #252526);
      border-right: 1px solid var(--vscode-widget-border, rgba(0,0,0,0.4));
    }
    .outline-item {
      display: block; width: 100%; box-sizing: border-box; padding: 4px 10px; border: 0; text-align: left;
      background: none; color: var(--vscode-sideBar-foreground, #ccc); cursor: pointer;
      font: 12px var(--vscode-font-family, sans-serif);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .outline-item:hover { background: var(--vscode-list-hoverBackground, rgba(128,128,128,0.2)); }
    .outline-item.active { background: var(--vscode-list-activeSelectionBackground, #04395e); color: var(--vscode-list-activeSelectionForeground, #fff); }
    #scroll { flex: 1 1 auto; overflow: auto; padding: 20px; outline: none; position: relative; }
    #loading, #error { color: #eee; text-align: center; padding: 40px; font-family: sans-serif; }
    #error { display: none; color: #ff8a80; white-space: pre-wrap; }
    .spinner {
      width: 28px; height: 28px; margin: 0 auto 14px; border-radius: 50%;
      border: 3px solid rgba(255,255,255,0.25); border-top-color: #fff; animation: spin 0.9s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  </style>
</head>
<body data-config="${configAttribute(pdfjsConfig(assets))}">
  <div id="toolbar" role="toolbar" aria-label="PDF viewer">
    <button id="toggleOutline" title="Show or hide bookmarks" aria-pressed="false" disabled>☰ Bookmarks</button>
    <span class="sep"></span>
    <button id="prev" title="Previous page (Page Up)" aria-label="Previous page">▲</button>
    <input id="pageNum" type="text" value="1" inputmode="numeric" aria-label="Page number"> / <span id="pageCount">?</span>
    <button id="next" title="Next page (Page Down)" aria-label="Next page">▼</button>
    <span class="sep"></span>
    <button id="zoomOut" title="Zoom out (Ctrl+-)" aria-label="Zoom out">−</button>
    <span id="zoomLevel">100%</span>
    <button id="zoomIn" title="Zoom in (Ctrl+=)" aria-label="Zoom in">+</button>
    <button id="fitWidth" title="Fit width (Ctrl+0)">↔ Width</button>
    <button id="fitPage" title="Fit page">⤢ Page</button>
    <span id="busy" role="status" hidden>Updating…</span>
    <span class="spacer"></span>
    <button id="download" title="Save a copy">⤓ Save</button>
    <button id="print" title="Print (opens in the system PDF viewer)">🖨 Print</button>
    <button id="openExternal" title="Open in default app">↗ Open</button>
  </div>
  <div id="main">
    <nav id="outline" aria-label="Bookmarks" hidden></nav>
    <div id="scroll" tabindex="0">
      <div id="loading" role="status"><div class="spinner"></div><span id="loadingText">Loading PDF…</span></div>
      <div id="error" role="alert"></div>
      <div id="pages" class="pdf-pages"></div>
    </div>
  </div>
  <script type="module" nonce="${nonce}" src="${url('webview/viewer.mjs')}"></script>
</body>
</html>`;
}
