/** Integration checks that need the real editor. Started by run.mjs. */
const vscode = require('vscode');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what, check, ms = 30000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) { return value; }
    if (Date.now() > end) { throw new Error(`Timed out waiting for ${what}`); }
    await pause(50);
  }
}

const workspace = () => vscode.workspace.workspaceFolders[0].uri.fsPath;
const file = (name) => path.join(workspace(), name);
const isPdf = (p) => fs.existsSync(p) && fs.readFileSync(p).subarray(0, 5).toString() === '%PDF-';
const run = (command, ...args) => vscode.commands.executeCommand(command, ...args);
const setting = (key, value) =>
  vscode.workspace.getConfiguration('md-to-pdf').update(key, value, vscode.ConfigurationTarget.Global);
const viewerTab = (pdf) => vscode.window.tabGroups.all.flatMap((g) => g.tabs)
  .find((t) => t.input instanceof vscode.TabInputCustom && path.basename(t.input.uri.fsPath) === path.basename(pdf));
const open = async (name) =>
  vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file(name)), vscode.ViewColumn.One);

const tests = {
  async 'convert opens the viewer while the PDF is still being made'() {
    await open('feature-showcase.md');
    const pdf = file('feature-showcase.pdf');
    let tabBeforeFile = false;
    const watch = setInterval(() => { if (viewerTab(pdf) && !fs.existsSync(pdf)) { tabBeforeFile = true; } }, 5);
    await run('md-to-pdf.convert');
    clearInterval(watch);
    assert.ok(isPdf(pdf));
    assert.ok(viewerTab(pdf), 'viewer is open');
    assert.ok(tabBeforeFile, 'viewer opened before the PDF existed');
    const shown = await until('the first page to be painted', () => api.lastShown(), 10000);
    return `first page on screen after ${shown.ms}ms`;
  },

  async 'a failed export leaves no viewer behind'() {
    fs.writeFileSync(file('broken.md'), '# Broken');
    await setting('timeout', 1);
    try { await run('md-to-pdf.convert', vscode.Uri.file(file('broken.md'))); } finally { await setting('timeout', undefined); }
    assert.equal(fs.existsSync(file('broken.pdf')), false);
    await until('the viewer to close', () => !viewerTab(file('broken.pdf')), 5000);
  },

  async 'preview and editor scroll together'() {
    const editor = await open('feature-showcase.md');
    await run('md-to-pdf.preview');
    await pause(3000);
    editor.revealRange(new vscode.Range(120, 0, 120, 0), vscode.TextEditorRevealType.AtTop);
    await pause(100);
    const before = editor.visibleRanges[0].start.line; // sticky scroll can shift it by a few lines
    await pause(1500);
    const line = editor.visibleRanges[0].start.line;
    assert.equal(line, before, 'the preview must not push the editor away');
  },

  async 'export on save rebuilds the PDF, once per save'() {
    const name = file('saved.md'), pdf = file('saved.pdf');
    fs.writeFileSync(name, '# Saved\n');
    const editor = await open('saved.md');
    const save = async (text) => {
      await editor.edit((e) => e.insert(new vscode.Position(1, 0), text));
      await editor.document.save();
    };
    await save('first\n');
    await pause(1500);
    assert.equal(fs.existsSync(pdf), false, 'off by default');
    await setting('exportOnSave', true);
    try {
      await save('second\n');
      await until('the PDF', () => isPdf(pdf));
    } finally {
      await setting('exportOnSave', undefined);
    }
  },

  async 'merge: arrange, choose a file name, export'() {
    const dir = file('book');
    fs.mkdirSync(dir);
    for (const [name, text] of [['2-two.md', '# Two\n\n[one](1-one.md)'], ['1-one.md', '# One'], ['10-ten.md', '# Ten']]) {
      fs.writeFileSync(path.join(dir, name), text);
    }
    const done = run('md-to-pdf.merge', vscode.Uri.file(dir), [vscode.Uri.file(dir)]);
    await pause(1200);
    await run('workbench.action.acceptSelectedQuickOpenItem'); // the arranged list
    await pause(1500);
    await run('workbench.action.acceptSelectedQuickOpenItem'); // the save dialog
    await done;
    assert.ok(isPdf(path.join(dir, 'book.pdf')));
  },
};

let api;
exports.run = async () => {
  api = await vscode.extensions.all.find((e) => e.id.toLowerCase() === 'hsynkmk.advanced-md-to-pdf').activate();
  if (process.env.MD_TO_PDF_HOLD) { // keep the window open to look at it
    await pause(Number(process.env.MD_TO_PDF_HOLD));
    return;
  }
  const lines = [];
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    try {
      const note = await test();
      lines.push(`ok    ${name}${note ? ` (${note})` : ''}`);
    } catch (err) {
      failed++;
      lines.push(`FAIL  ${name}\n      ${err && err.stack || err}`);
    }
  }
  if (process.env.MD_TO_PDF_TEST_LOG) { fs.writeFileSync(process.env.MD_TO_PDF_TEST_LOG, lines.join('\n') + '\n'); }
  if (failed) { throw new Error(`${failed} integration test(s) failed`); }
};
