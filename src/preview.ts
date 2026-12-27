/**
 * Live preview panel.
 *
 * Renders a Markdown document through the SAME pipeline used for PDF export
 * (renderMarkdownBody), so what you see matches what you get. The page is sized
 * to the real paper format, orientation, margins and scale, so line wrapping and
 * table widths match the PDF. The webview updates as you type, follows the active
 * Markdown editor, and exposes a toolbar to change theme / page size / orientation
 * for a single export — plus Export to PDF and Export As… buttons.
 *
 * The "Exact pages" mode shows the PDF Chrome produces instead, refreshed after a
 * typing pause. Either way the preview and the editor scroll together.
 */

import * as vscode from 'vscode';
import * as path from 'path';

import { holdBrowser } from './browser';
import { renderMarkdownBody, extractFrontMatterTitle, RenderOptions, ThemeName } from './markdown';
import { cssLengthToPx, pageGeometry } from './page';
import { buildPreviewHtml } from './previewHtml';
import {
  getConfig,
  getRenderOptions as buildRenderOptions,
  getPdfOptions,
  frontMatterOverrides,
  mergeOverrides,
  resolveCustomCssPath,
  resolveOutputPath,
  askForPdfPath,
  exportWithProgress,
  fileJob,
  renderTextToPdf,
  saveForExport,
  ConversionCancelled,
  ConversionOverrides,
  PageFormat,
} from './convert';

const MARKDOWN_LANGUAGES = new Set(['markdown']);

export function isMarkdownDocument(doc: vscode.TextDocument | undefined): boolean {
  if (!doc) { return false; }
  if (MARKDOWN_LANGUAGES.has(doc.languageId)) { return true; }
  const ext = path.extname(doc.uri.fsPath).toLowerCase();
  return ext === '.md' || ext === '.markdown';
}

type PreviewMode = 'fast' | 'exact';

/** State the webview persists so the panel survives window reloads. */
interface SavedState {
  doc?: string;
  overrides?: ConversionOverrides;
  mode?: PreviewMode;
}

/** Ignore the scroll event our own scrolling causes on the other side. */
const SYNC_QUIET_MS = 250;
/** Typing pause before the exact preview is rendered again. */
const EXACT_DELAY_MS = 600;

/** Whether `child` is `parent` or inside it (case-insensitive on Windows). */
function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export class PreviewPanel {
  public static readonly viewType = 'md-to-pdf.preview';
  private static current: PreviewPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private readonly extensionPath: string;
  private disposables: vscode.Disposable[] = [];

  private docUri: vscode.Uri;
  private overrides: ConversionOverrides = {};
  private roots: vscode.Uri[] = [];
  private updateTimer: NodeJS.Timeout | undefined;
  private busy = false;
  private mode: PreviewMode = 'fast';
  private exactTimer: NodeJS.Timeout | undefined;
  private exactRun: vscode.CancellationTokenSource | undefined;
  /** The exact pages are outdated (text changed while the panel was hidden or in fast mode). */
  private exactStale = true;
  private editorQuietUntil = 0;
  private readonly releaseBrowser = holdBrowser();

  public static createOrShow(
    extensionUri: vscode.Uri,
    extensionPath: string,
    document: vscode.TextDocument
  ): void {
    const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One;
    const beside = column === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.Beside;

    if (PreviewPanel.current) {
      PreviewPanel.current.panel.reveal(beside, true);
      PreviewPanel.current.setDocument(document);
      return;
    }

    const roots = PreviewPanel.resourceRoots(extensionUri, document.uri);
    const panel = vscode.window.createWebviewPanel(
      PreviewPanel.viewType,
      'PDF Preview',
      { viewColumn: beside, preserveFocus: true },
      {
        enableScripts: true,
        enableFindWidget: true,
        retainContextWhenHidden: true,
        localResourceRoots: roots,
      }
    );

    PreviewPanel.current = new PreviewPanel(panel, extensionUri, extensionPath, document);
  }

  /** Reattach to a panel restored by VS Code after a window reload. */
  public static revive(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    extensionPath: string,
    document: vscode.TextDocument,
    saved: SavedState = {}
  ): void {
    PreviewPanel.current?.panel.dispose();
    PreviewPanel.current = new PreviewPanel(panel, extensionUri, extensionPath, document, saved);
  }

  private static resourceRoots(extensionUri: vscode.Uri, docUri: vscode.Uri): vscode.Uri[] {
    const roots: vscode.Uri[] = [vscode.Uri.joinPath(extensionUri, 'out')];
    roots.push(vscode.Uri.file(path.dirname(docUri.fsPath)));
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      roots.push(folder.uri);
    }
    const cssPath = resolveCustomCssPath(getConfig(docUri), docUri.fsPath);
    if (cssPath) {
      roots.push(vscode.Uri.file(path.dirname(cssPath)));
    }
    return roots;
  }

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    extensionPath: string,
    document: vscode.TextDocument,
    saved: SavedState = {}
  ) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.extensionPath = extensionPath;
    this.docUri = document.uri;
    this.overrides = { ...saved.overrides };
    this.mode = saved.mode === 'exact' ? 'exact' : 'fast';

    this.applyWebviewOptions();

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.panel.webview.onDidReceiveMessage(
      (msg) => this.handleMessage(msg),
      null,
      this.disposables
    );

    // Re-render as the tracked document changes (debounced).
    vscode.workspace.onDidChangeTextDocument(
      (e) => {
        if (e.document.uri.toString() === this.docUri.toString()) {
          this.scheduleUpdate();
        }
      },
      null,
      this.disposables
    );

    // Scroll along with the editor.
    vscode.window.onDidChangeTextEditorVisibleRanges(
      (e) => {
        if (e.textEditor.document.uri.toString() === this.docUri.toString() && Date.now() > this.editorQuietUntil) {
          this.scrollToEditor(e.textEditor);
        }
      },
      null,
      this.disposables
    );

    // Exact pages are not rendered while nobody can see them.
    this.panel.onDidChangeViewState(
      () => { if (this.panel.visible && this.exactStale) { this.scheduleExact(0); } },
      null,
      this.disposables
    );

    // Follow the active Markdown editor, like the built-in preview.
    vscode.window.onDidChangeActiveTextEditor(
      (editor) => {
        if (editor && isMarkdownDocument(editor.document) && editor.document.uri.scheme !== 'untitled') {
          this.setDocument(editor.document);
        }
      },
      null,
      this.disposables
    );

    // Re-render when any extension setting changes (theme, fonts, custom CSS, ...).
    vscode.workspace.onDidChangeConfiguration(
      (e) => {
        if (e.affectsConfiguration('md-to-pdf')) {
          if (e.affectsConfiguration('md-to-pdf.customCss')) { this.applyWebviewOptions(); }
          this.update();
        }
      },
      null,
      this.disposables
    );

    const { webview } = this.panel;
    webview.html = buildPreviewHtml({
      cspSource: webview.cspSource,
      url: (p) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'out', ...p.split('/'))).toString(),
    });
  }

  private get scrollSync(): boolean {
    return getConfig(this.docUri).get<boolean>('preview.scrollSync', true);
  }

  private editor(): vscode.TextEditor | undefined {
    return vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === this.docUri.toString());
  }

  /** Scroll the preview to the first line visible in the editor. */
  private scrollToEditor(editor: vscode.TextEditor | undefined): void {
    const line = editor?.visibleRanges[0]?.start.line;
    if (line !== undefined && this.scrollSync) {
      this.panel.webview.postMessage({ type: 'scrollTo', line });
    }
  }

  /** Scroll the editor to a line reported by the preview. */
  private scrollEditorTo(line: number): void {
    const editor = this.editor();
    if (!editor || !this.scrollSync) { return; }
    this.editorQuietUntil = Date.now() + SYNC_QUIET_MS;
    const target = Math.min(Math.max(0, Math.floor(line)), editor.document.lineCount - 1);
    editor.revealRange(new vscode.Range(target, 0, target, 0), vscode.TextEditorRevealType.AtTop);
  }

  /** Double-click in the preview: put the cursor on that line. */
  private async revealLine(line: number): Promise<void> {
    const doc = await this.loadDocument();
    if (!doc) { return; }
    const position = new vscode.Position(Math.min(Math.max(0, line), doc.lineCount - 1), 0);
    this.editorQuietUntil = Date.now() + SYNC_QUIET_MS;
    await vscode.window.showTextDocument(doc, {
      viewColumn: this.editor()?.viewColumn ?? vscode.ViewColumn.One,
      selection: new vscode.Range(position, position),
    });
  }

  /** (Re)apply resource roots for the current document (its folder, workspace, custom CSS folder). */
  private applyWebviewOptions(): void {
    this.roots = PreviewPanel.resourceRoots(this.extensionUri, this.docUri);
    this.panel.webview.options = {
      enableScripts: true,
      localResourceRoots: this.roots,
    };
  }

  private setDocument(document: vscode.TextDocument): void {
    if (this.docUri.toString() === document.uri.toString()) {
      this.update();
      return;
    }
    this.docUri = document.uri;
    this.applyWebviewOptions();
    this.update(true);
  }

  private scheduleUpdate(): void {
    if (this.updateTimer) { clearTimeout(this.updateTimer); }
    this.updateTimer = setTimeout(() => this.update(), 250);
  }

  private getDocument(): vscode.TextDocument | undefined {
    return vscode.workspace.textDocuments.find(
      (d) => d.uri.toString() === this.docUri.toString()
    );
  }

  /** The previewed document, reopened from disk if its editor was closed. */
  private async loadDocument(): Promise<vscode.TextDocument | undefined> {
    const open = this.getDocument();
    if (open || this.docUri.scheme !== 'file') { return open; }
    try {
      return await vscode.workspace.openTextDocument(this.docUri);
    } catch {
      return undefined; // deleted or renamed
    }
  }

  /** Front matter (`pdf:`) first, then the toolbar choices on top — same layering as the export. */
  private effectiveOverrides(text: string): ConversionOverrides {
    return mergeOverrides(frontMatterOverrides(text), this.overrides);
  }

  /**
   * Build RenderOptions configured for the webview surface. Reuses the exact
   * option assembly of the PDF path (including custom CSS) so preview output
   * cannot drift from what gets exported.
   */
  private getRenderOptions(overrides: ConversionOverrides): RenderOptions {
    const webview = this.panel.webview;
    const toAssetUri = (absPath: string) => webview.asWebviewUri(vscode.Uri.file(absPath)).toString();
    const rootPaths = this.roots.map((r) => r.fsPath);
    return {
      ...buildRenderOptions(getConfig(this.docUri), this.extensionPath, this.docUri.fsPath, overrides, toAssetUri),
      assetMode: 'webview',
      toAssetUri,
      // Images the webview can load directly are referenced, not re-embedded on every keystroke.
      canServe: (absPath: string) => rootPaths.some((root) => isInside(root, absPath)),
      sourceLines: true,
    };
  }

  private async update(resetScroll = false): Promise<void> {
    const docUri = this.docUri;
    const doc = await this.loadDocument();
    // Skip if the panel moved on to another document (or closed) meanwhile.
    if (!doc || docUri.toString() !== this.docUri.toString() || PreviewPanel.current !== this) { return; }

    const text = doc.getText();
    const title = extractFrontMatterTitle(text) ?? path.basename(this.docUri.fsPath);
    this.panel.title = `Preview: ${title}`;

    let payload;
    try {
      const config = getConfig(this.docUri);
      const overrides = this.effectiveOverrides(text);
      const opts = this.getRenderOptions(overrides);
      const pdf = getPdfOptions(config, opts.theme, overrides);
      const geometry = pageGeometry(pdf.format, pdf.landscape, pdf.margins, pdf.scale);
      const fallbackTitle = path.basename(this.docUri.fsPath, path.extname(this.docUri.fsPath));
      const { content, styles, hasMermaid } = renderMarkdownBody(text, opts, fallbackTitle);
      payload = {
        type: 'update',
        content,
        styles,
        bodyClass: `theme-${opts.theme}`,
        hasMermaid,
        mermaidTheme: pdf.mermaidTheme,
        resetScroll,
        mode: this.mode,
        tables: pdf.tables,
        lineCount: doc.lineCount,
        scrollSync: this.scrollSync,
        // Effective values keep the toolbar in sync with settings and front matter.
        toolbar: { theme: opts.theme, format: pdf.format, landscape: pdf.landscape },
        page: {
          width: geometry.pageWidth,
          contentWidth: geometry.contentWidth,
          contentHeight: geometry.contentHeight,
          scale: pdf.scale,
          margins: {
            top: cssLengthToPx(pdf.margins.top),
            right: cssLengthToPx(pdf.margins.right),
            bottom: cssLengthToPx(pdf.margins.bottom),
            left: cssLengthToPx(pdf.margins.left),
          },
        },
        // Persisted by the webview (setState) so the panel survives window reloads.
        state: { doc: this.docUri.toString(), overrides: this.overrides, mode: this.mode } as SavedState,
      };
    } catch (err) {
      payload = {
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      };
    }
    this.panel.webview.postMessage(payload);
    if (resetScroll) { this.scrollToEditor(this.editor()); }

    this.exactStale = true;
    this.scheduleExact(resetScroll ? 0 : EXACT_DELAY_MS, resetScroll);
  }

  /** (Re)render the exact pages after a pause, dropping any render that is now outdated. */
  private scheduleExact(delay: number, resetScroll = false): void {
    if (this.mode !== 'exact' || !this.panel.visible) { return; }
    if (this.exactTimer) { clearTimeout(this.exactTimer); }
    this.exactRun?.cancel();
    this.exactTimer = setTimeout(() => this.renderExact(resetScroll), delay);
  }

  private async renderExact(resetScroll: boolean): Promise<void> {
    const doc = await this.loadDocument();
    if (!doc || PreviewPanel.current !== this) { return; }
    const run = new vscode.CancellationTokenSource();
    this.exactRun = run;
    this.exactStale = false;
    const { webview } = this.panel;
    webview.postMessage({ type: 'rendering', value: true });
    try {
      const { data, headings } = await renderTextToPdf(
        doc.getText(), this.docUri.fsPath, this.extensionPath, this.overrides, run.token
      );
      // A copy, because VS Code only transfers plain Uint8Arrays as binary.
      if (this.exactRun === run) {
        webview.postMessage({ type: 'pdf', data: new Uint8Array(data), headings, resetScroll });
      }
    } catch (err) {
      if (this.exactRun === run && !(err instanceof ConversionCancelled)) {
        webview.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    } finally {
      if (this.exactRun === run) { webview.postMessage({ type: 'rendering', value: false }); }
      run.dispose();
    }
  }

  private async handleMessage(msg: any): Promise<void> {
    switch (msg?.type) {
      case 'ready':
        await this.update(true);
        break;
      case 'scrolled':
        this.scrollEditorTo(Number(msg.line) || 0);
        break;
      case 'revealLine':
        await this.revealLine(Number(msg.line) || 0);
        break;
      case 'setMode':
        this.mode = msg.value === 'exact' ? 'exact' : 'fast';
        this.exactRun?.cancel();
        // The update also stores the choice in the webview state.
        await this.update();
        if (this.mode === 'exact') { this.scheduleExact(0); }
        break;
      case 'setTheme':
        this.overrides.theme = msg.value as ThemeName;
        this.update();
        break;
      case 'setFormat':
        this.overrides.format = msg.value as PageFormat;
        this.update();
        break;
      case 'setOrientation':
        this.overrides.landscape = !!msg.value;
        this.update();
        break;
      case 'export':
        await this.export(false);
        break;
      case 'exportAs':
        await this.export(true);
        break;
      case 'openLink':
        await this.openLink(String(msg.href ?? ''));
        break;
    }
  }

  /** Open a link clicked in the preview: web links externally, local files in VS Code. */
  private async openLink(href: string): Promise<void> {
    if (!href) { return; }
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^file:/i.test(href) && !/^[a-z]:[\\/]/i.test(href)) {
      await vscode.env.openExternal(vscode.Uri.parse(href));
      return;
    }

    let target: vscode.Uri;
    if (/^file:/i.test(href)) {
      target = vscode.Uri.parse(href);
    } else {
      const [pathPart] = href.split(/[?#]/);
      let decoded = pathPart;
      try { decoded = decodeURIComponent(pathPart); } catch { /* keep raw */ }
      const docDir = path.dirname(this.docUri.fsPath);
      const workspace = vscode.workspace.getWorkspaceFolder(this.docUri)?.uri.fsPath ?? docDir;
      const abs = path.isAbsolute(decoded) && !/^[\\/]/.test(decoded)
        ? decoded
        : decoded.startsWith('/') ? path.join(workspace, decoded) : path.resolve(docDir, decoded);
      target = vscode.Uri.file(abs);
    }

    try {
      if (/\.(md|markdown)$/i.test(target.fsPath)) {
        const doc = await vscode.workspace.openTextDocument(target);
        await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One });
      } else {
        await vscode.commands.executeCommand('vscode.open', target);
      }
    } catch (err) {
      vscode.window.showErrorMessage(
        `MD to PDF: could not open ${target.fsPath}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private async export(pickLocation: boolean): Promise<void> {
    if (this.busy) { return; }
    const doc = await this.loadDocument();
    if (!doc) {
      vscode.window.showErrorMessage('MD to PDF: the previewed file no longer exists.');
      return;
    }
    if (this.docUri.scheme !== 'file') {
      vscode.window.showErrorMessage('MD to PDF: save the file to disk before exporting it.');
      return;
    }
    await saveForExport(doc);

    const filePath = this.docUri.fsPath;

    let saveAs: string | undefined;
    if (pickLocation) {
      const defaultPath = resolveOutputPath(filePath, getConfig(this.docUri));
      saveAs = await askForPdfPath(defaultPath);
      if (!saveAs) { return; }
    }

    this.busy = true;
    this.panel.webview.postMessage({ type: 'exporting', value: true });
    try {
      await exportWithProgress(fileJob(filePath, this.extensionPath, this.overrides, saveAs));
    } finally {
      this.busy = false;
      this.panel.webview.postMessage({ type: 'exporting', value: false });
    }
  }

  private dispose(): void {
    if (PreviewPanel.current === this) { PreviewPanel.current = undefined; }
    if (this.updateTimer) { clearTimeout(this.updateTimer); }
    if (this.exactTimer) { clearTimeout(this.exactTimer); }
    this.exactRun?.cancel();
    this.releaseBrowser();
    this.panel.dispose();
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
  }
}

/**
 * Restores the preview panel after a window reload from the state the webview
 * persisted (document uri + toolbar overrides).
 */
export class PreviewPanelSerializer implements vscode.WebviewPanelSerializer {
  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly extensionPath: string
  ) { }

  async deserializeWebviewPanel(panel: vscode.WebviewPanel, state: unknown): Promise<void> {
    const saved = (state ?? {}) as SavedState;

    let document: vscode.TextDocument | undefined;
    if (typeof saved.doc === 'string') {
      try {
        document = await vscode.workspace.openTextDocument(vscode.Uri.parse(saved.doc, true));
      } catch {
        // File was removed/renamed while the window was closed.
      }
    }
    if (!document) {
      const active = vscode.window.activeTextEditor?.document;
      if (isMarkdownDocument(active)) { document = active; }
    }
    if (!document) {
      panel.dispose();
      return;
    }

    PreviewPanel.revive(panel, this.extensionUri, this.extensionPath, document, saved);
  }
}
