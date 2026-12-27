/**
 * Internal PDF viewer (custom editor for *.pdf).
 *
 * This is the extension side: it reads the file, posts its bytes to the webview
 * and refreshes when the file changes. An export announces its PDF beforehand
 * (`expectPdf`), so the viewer can open and load while Chrome is still rendering.
 */

import * as vscode from 'vscode';
import * as path from 'path';

import { fileKey } from './markdown';
import { buildViewerHtml } from './viewerHtml';

/** A PDF that is being generated. Exactly one of `ready` / `failed` must be called. */
export interface ExpectedPdf {
  /** The file has been written; `data` is shown without reading it back. */
  ready(data: Uint8Array): void;
  failed(): void;
}

interface OpenViewer {
  show(data: Uint8Array): void;
  setGenerating(value: boolean): void;
}

const openViewers = new Map<string, OpenViewer>();
/** PDFs being generated right now. */
const generating = new Set<string>();
/** When the export of a PDF started, until its first page is on screen (for the log). */
const startTimes = new Map<string, number>();

let onShown: (pdfPath: string, ms: number) => void = () => undefined;

/** Announce that `pdfPath` is about to be (re)written by an export. */
export function expectPdf(pdfPath: string): ExpectedPdf {
  const key = fileKey(pdfPath);
  generating.add(key);
  startTimes.set(key, Date.now());
  openViewers.get(key)?.setGenerating(true);
  return {
    ready(data) {
      generating.delete(key);
      openViewers.get(key)?.show(data);
    },
    failed() {
      generating.delete(key);
      startTimes.delete(key);
      openViewers.get(key)?.setGenerating(false);
    },
  };
}

/** Close viewer tabs of a PDF that was never created. */
export async function closeViewer(pdfPath: string): Promise<void> {
  const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs).filter((tab) =>
    tab.input instanceof vscode.TabInputCustom &&
    tab.input.viewType === PdfViewerProvider.viewType &&
    fileKey(tab.input.uri.fsPath) === fileKey(pdfPath));
  if (tabs.length) { await vscode.window.tabGroups.close(tabs, true); }
}

export class PdfViewerProvider implements vscode.CustomReadonlyEditorProvider {
  public static readonly viewType = 'md-to-pdf.viewer';

  constructor(private readonly _extensionUri: vscode.Uri) { }

  public static register(
    context: vscode.ExtensionContext,
    shown: (pdfPath: string, ms: number) => void
  ): vscode.Disposable {
    onShown = shown;
    return vscode.window.registerCustomEditorProvider(
      PdfViewerProvider.viewType,
      new PdfViewerProvider(context.extensionUri),
      {
        webviewOptions: {
          retainContextWhenHidden: true,
          enableFindWidget: true,
        },
        supportsMultipleEditorsPerDocument: false,
      }
    );
  }

  async openCustomDocument(uri: vscode.Uri): Promise<vscode.CustomDocument> {
    return { uri, dispose: () => { } };
  }

  async resolveCustomEditor(document: vscode.CustomDocument, webviewPanel: vscode.WebviewPanel): Promise<void> {
    const { webview } = webviewPanel;
    const out = vscode.Uri.joinPath(this._extensionUri, 'out');
    // The PDF bytes are read here and posted to the webview, so only our bundled
    // assets need to be loadable — this works for any file system scheme.
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(out, 'pdfjs'), vscode.Uri.joinPath(out, 'webview')],
    };

    const key = fileKey(document.uri.fsPath);
    let disposed = false;
    let isReady = false;
    /** Bytes that arrived before the webview had started. */
    let queued: Uint8Array | undefined;
    /** What is on screen, so our own write does not trigger a second load. */
    let shownVersion = '';

    const version = async (): Promise<string> => {
      try {
        const stat = await vscode.workspace.fs.stat(document.uri);
        return `${stat.mtime}:${stat.size}`;
      } catch {
        return '';
      }
    };
    const post = async (message: unknown) => {
      if (!disposed) { await webview.postMessage(message); }
    };
    // Copy into a plain Uint8Array: the extension host returns a Node Buffer, whose
    // toJSON() turns it into {type:'Buffer', data:[…]} before VS Code can transfer
    // it to the webview as binary.
    const load = (data: Uint8Array, keepPosition: boolean) =>
      post({ type: 'load', data: new Uint8Array(data), keepPosition });

    const sendPdf = async (keepPosition: boolean) => {
      try {
        const current = await version();
        const data = await vscode.workspace.fs.readFile(document.uri);
        shownVersion = current;
        await load(data, keepPosition);
      } catch (err) {
        await post({ type: 'loadError', message: err instanceof Error ? err.message : String(err), keepPosition });
      }
    };

    const viewer: OpenViewer = {
      show: (data) => {
        version().then((v) => { shownVersion = v; }, () => undefined);
        if (isReady) { load(data, true); } else { queued = data; }
      },
      setGenerating: (value) => {
        if (!isReady) { return; }
        post({ type: 'generating', value });
        // The export failed before this viewer had anything to show: fall back to the file.
        if (!value && !shownVersion) { sendPdf(false); }
      },
    };
    openViewers.set(key, viewer);

    // Auto-refresh when the file changes on disk (e.g. rebuilt by another tool).
    // Writes arrive as bursts of events, so reloads are debounced.
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.joinPath(document.uri, '..'), path.posix.basename(document.uri.path))
    );
    let reloadTimer: NodeJS.Timeout | undefined;
    const reload = () => {
      if (reloadTimer) { clearTimeout(reloadTimer); }
      reloadTimer = setTimeout(async () => {
        reloadTimer = undefined;
        if (await version() !== shownVersion) { await sendPdf(true); }
      }, 300);
    };
    watcher.onDidChange(reload);
    watcher.onDidCreate(reload);

    const msgSub = webview.onDidReceiveMessage((msg) => {
      switch (msg?.type) {
        case 'ready':
          isReady = true;
          if (queued) { load(queued, false); queued = undefined; }
          else if (generating.has(key)) { post({ type: 'generating', value: true }); }
          else { sendPdf(false); }
          break;
        case 'retry':
          sendPdf(true);
          break;
        case 'shown': {
          const started = startTimes.get(key);
          startTimes.delete(key);
          if (started) { onShown(document.uri.fsPath, Date.now() - started); }
          break;
        }
        default:
          this._handleMessage(msg, document.uri);
      }
    });

    webviewPanel.onDidDispose(() => {
      disposed = true;
      if (openViewers.get(key) === viewer) { openViewers.delete(key); }
      if (reloadTimer) { clearTimeout(reloadTimer); }
      watcher.dispose();
      msgSub.dispose();
    });

    webview.html = buildViewerHtml({
      cspSource: webview.cspSource,
      url: (p) => webview.asWebviewUri(vscode.Uri.joinPath(out, ...p.split('/'))).toString(),
    });
  }

  private async _handleMessage(msg: any, pdfUri: vscode.Uri): Promise<void> {
    switch (msg?.type) {
      case 'openExternal':
        await vscode.env.openExternal(pdfUri);
        break;
      case 'openLink': {
        const url = String(msg.url ?? '');
        if (/^(https?|mailto):/i.test(url)) {
          await vscode.env.openExternal(vscode.Uri.parse(url));
        } else if (/^file:/i.test(url)) {
          await vscode.commands.executeCommand('vscode.open', vscode.Uri.parse(url));
        }
        break;
      }
      case 'download': {
        const name = path.posix.basename(pdfUri.path).replace(/\.pdf$/i, '');
        const target = await vscode.window.showSaveDialog({
          defaultUri: vscode.Uri.joinPath(pdfUri, '..', `${name}-copy.pdf`),
          filters: { PDF: ['pdf'] },
          saveLabel: 'Save a copy',
        });
        if (target) {
          try {
            await vscode.workspace.fs.copy(pdfUri, target, { overwrite: true });
            vscode.window.showInformationMessage(`Saved a copy to ${target.fsPath}`);
          } catch (err) {
            vscode.window.showErrorMessage(
              `Could not save a copy: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }
        break;
      }
    }
  }
}
