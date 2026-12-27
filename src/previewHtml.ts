/** Page shell of the live preview; behaviour lives in src/webview/preview.mjs. */

import { escapeHtml } from './markdown';
import { PAGE_FORMATS } from './page';
import { THEME_INFO, THEMES } from './themes';
import { configAttribute, getNonce, pdfjsConfig, WebviewAssets } from './webviewHtml';

export function buildPreviewHtml(assets: WebviewAssets): string {
  const nonce = getNonce();
  const { cspSource } = assets;
  const url = (p: string) => escapeHtml(assets.url(p));
  const config = { ...pdfjsConfig(assets), mermaid: assets.url('mermaid/mermaid.esm.min.mjs') };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} blob: data: https:; media-src ${cspSource} https:; style-src ${cspSource} 'unsafe-inline'; font-src ${cspSource} blob: data:; script-src ${cspSource} 'nonce-${nonce}' 'unsafe-eval'; worker-src ${cspSource} blob:; connect-src ${cspSource} blob: data:;">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>PDF Preview</title>
  <link rel="stylesheet" href="${url('pdfjs/pdf_viewer.css')}">
  <link rel="stylesheet" href="${url('webview/pdfView.css')}">
  <style>
    [hidden] { display: none !important; }
    html, body { height: 100%; margin: 0; padding: 0; }
    /* Page chrome uses ID selectors with explicit colours so the injected
       document theme CSS (bare body/:root rules) cannot clobber it. */
    body { display: flex; flex-direction: column; }
    #toolbar {
      display: flex; align-items: center; gap: 8px;
      padding: 6px 10px; flex: 0 0 auto;
      background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background));
      color: var(--vscode-foreground);
      font-family: var(--vscode-font-family); line-height: normal;
      border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.35));
      flex-wrap: wrap;
    }
    #toolbar label, #toolbar span { color: var(--vscode-foreground); font-size: 12px; }
    #toolbar label { display: inline-flex; align-items: center; gap: 4px; }
    #toolbar select, #toolbar button {
      font-size: 12px; padding: 3px 8px; border-radius: 4px;
      border: 1px solid var(--vscode-button-border, transparent);
      background: var(--vscode-button-secondaryBackground, var(--vscode-input-background));
      color: var(--vscode-button-secondaryForeground, var(--vscode-input-foreground));
      cursor: pointer;
    }
    #toolbar .actions { display: flex; gap: 8px; margin-left: auto; }
    #toolbar #status, #toolbar #pdfBusy { opacity: 0.75; }
    #toolbar button.primary {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
    }
    #toolbar button:disabled { opacity: 0.5; cursor: default; }
    #scroll, #pdfScroll {
      flex: 1 1 auto; overflow: auto; box-sizing: border-box; position: relative;
      background: var(--vscode-editor-background);
    }
    #scroll { padding: 24px; }
    #pdfScroll { padding: 20px; }
    #page {
      position: relative; margin: 0 auto; box-sizing: border-box;
      /* Follow the document theme's canvas so dark themes stay readable. */
      background: var(--color-canvas-default, #ffffff);
      box-shadow: 0 2px 14px rgba(0,0,0,0.25);
      border-radius: 2px;
      width: 794px; padding: 57px;
    }
    #content { box-sizing: border-box; }
    #stage { position: absolute; left: -99999px; top: 0; visibility: hidden; }
    .page-guide {
      position: absolute; left: 0; right: 0; height: 0; pointer-events: none;
      border-top: 1px dashed #e8590c;
    }
    .page-guide::after {
      content: attr(data-label); position: absolute; right: 0; top: 0; padding: 1px 6px;
      font: 10px sans-serif; color: #ffffff; background: #c2410c; border-radius: 0 0 0 4px;
    }
    #pdfLoading { padding: 40px; text-align: center; color: var(--vscode-foreground); font-family: var(--vscode-font-family); }
    #error {
      display: none; margin: 12px auto; max-width: 880px;
      padding: 12px 16px; border-radius: 6px; color: var(--vscode-foreground);
      background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
      border: 1px solid var(--vscode-inputValidation-errorBorder, #be1100);
      white-space: pre-wrap; font-family: var(--vscode-editor-font-family, monospace);
    }
  </style>
  <style id="doc-styles"></style>
</head>
<body data-config="${configAttribute(config)}">
  <div id="toolbar" role="toolbar" aria-label="PDF preview">
    <label>Theme <select id="theme">
      ${THEMES.map((t) => `<option value="${t}">${THEME_INFO[t].label}</option>`).join('')}
    </select></label>
    <label>Page <select id="format">
      ${PAGE_FORMATS.map((f) => `<option value="${f}">${f}</option>`).join('')}
    </select></label>
    <label><input type="checkbox" id="landscape"> Landscape</label>
    <label title="Show the finished PDF instead of the fast view. Page breaks are exact; updates take a moment longer."><input type="checkbox" id="exact"> Exact pages</label>
    <span id="status" role="status"></span>
    <span id="pdfBusy" hidden>Updating…</span>
    <div class="actions">
      <button id="exportAs">Export As…</button>
      <button id="export" class="primary">Export to PDF</button>
    </div>
  </div>
  <div id="error" role="alert"></div>
  <div id="scroll">
    <div id="page"><div id="content" class="markdown-body"></div><div id="guides" aria-hidden="true"></div></div>
  </div>
  <div class="markdown-body" aria-hidden="true"><pre id="stage" class="mermaid"></pre></div>
  <div id="pdfScroll" hidden>
    <div id="pdfLoading">Rendering exact pages…</div>
    <div id="pdfPages" class="pdf-pages"></div>
  </div>
  <script type="module" nonce="${nonce}" src="${url('webview/preview.mjs')}"></script>
</body>
</html>`;
}
