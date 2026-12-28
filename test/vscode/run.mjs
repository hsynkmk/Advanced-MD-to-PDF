/**
 * Runs suite.js inside a real VS Code with a throw-away profile:
 *   npm run test:vscode            (uses the installed VS Code)
 *   VSCODE_PATH=... npm run test:vscode
 *   VSCODE_VERSION=1.101.0 npm run test:vscode   (downloads that version, or "stable")
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const downloaded = process.env.VSCODE_VERSION
  ? await (await import('@vscode/test-electron')).downloadAndUnzipVSCode(process.env.VSCODE_VERSION)
  : undefined;
const candidates = [
  downloaded,
  process.env.VSCODE_PATH,
  path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
  path.join(process.env.ProgramFiles ?? '', 'Microsoft VS Code', 'Code.exe'),
  '/Applications/Visual Studio Code.app/Contents/MacOS/Electron',
  '/usr/share/code/code',
];
const code = candidates.find((p) => p && path.isAbsolute(p) && fs.existsSync(p));
if (!code) { console.error('VS Code not found; set VSCODE_PATH.'); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'md-to-pdf-vscode-'));
const workspace = path.join(tmp, 'workspace');
fs.cpSync(path.join(root, 'examples'), workspace, { recursive: true });
fs.mkdirSync(path.join(tmp, 'user', 'User'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'user', 'User', 'settings.json'), JSON.stringify({
  'files.simpleDialog.enable': true, // save dialogs that a test can answer
  'workbench.startupEditor': 'none',
  'workbench.colorTheme': 'Default Dark Modern',
  'telemetry.telemetryLevel': 'off',
  'update.mode': 'none',
  'chat.disableAIFeatures': true,
}));

const env = { ...process.env };
// Set when this is started from VS Code's own terminal; it would run Code as plain Node.
for (const key of Object.keys(env)) { if (/^(ELECTRON_|VSCODE_(?!PATH))/.test(key)) { delete env[key]; } }

const log = path.join(tmp, 'results.txt');
env.MD_TO_PDF_TEST_LOG = log;
const child = spawn(code, [
  workspace, '--new-window', '--wait', '--skip-welcome', '--skip-release-notes', '--disable-extensions', '--disable-workspace-trust',
  `--user-data-dir=${path.join(tmp, 'user')}`, `--extensions-dir=${path.join(tmp, 'extensions')}`,
  `--extensionDevelopmentPath=${root}`, `--extensionTestsPath=${path.join(root, 'test', 'vscode', 'suite.js')}`,
  ...process.argv.slice(2),
], { env, stdio: 'ignore' });

child.on('exit', (exitCode) => {
  console.log(fs.existsSync(log) ? fs.readFileSync(log, 'utf-8') : 'VS Code wrote no results.');
  if (!process.env.KEEP) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* still locked */ } }
  process.exit(exitCode ?? 1);
});
