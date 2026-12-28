<p align="center">
  <img src="icon.png" width="112" alt="Advanced MD to PDF logo">
</p>

<h1 align="center">Advanced MD to PDF</h1>

<p align="center">
  <b>Turn Markdown into polished PDFs in one click, with a preview that scrolls along, tables that always fit, and many files merged into one document.</b>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-yellow.svg" alt="MIT license"></a>
</p>

<p align="center">
  <a href="docs/GUIDE.md"><b>📖 Read the user guide</b></a>
</p>

---

## 🚀 Quick start

1. Open any `.md` file.
2. Press **`Ctrl+Alt+P`** (`Cmd+Alt+P` on macOS), or click the **PDF** icon in the editor title bar.
3. The PDF opens right inside VS Code. No setup: Chrome is detected, or downloaded once if you have none.

Want to see it while you write? Click the **preview** icon, or press `Ctrl+K Ctrl+Alt+V`.

![Live preview next to the editor](images/preview.png)

## ✨ Features

| | |
|---|---|
| 👀 **[Live preview](docs/GUIDE.md#live-preview)** | Real paper size, updated as you type, and scrolling together with the editor. Switch to **Exact pages** to see the finished PDF. |
| 📚 **[Merge files](docs/GUIDE.md#merging-files-into-one-pdf)** | Combine files or a folder into one PDF, in your order, with a contents page and working links between files. |
| 📐 **[Layout that fits](docs/GUIDE.md#page-layout)** | Wide tables, tall diagrams, long code and equations are fitted to the page. |
| 🎨 **[Five themes](docs/GUIDE.md#themes-and-styling)** | GitHub Light and Dark, Academic, Modern Report and Compact, plus your own fonts and CSS. |
| 📊 **[Diagrams and math](docs/GUIDE.md#writing-markdown-for-pdf)** | Mermaid diagrams as crisp vector graphics, and KaTeX equations. |
| 📑 **[Rich Markdown](docs/GUIDE.md#more-syntax)** | GitHub alerts, task lists, footnotes, table of contents, emoji, highlights, definition lists and more. |
| 🔖 **[Bookmarks and covers](docs/GUIDE.md#cover-page)** | Headings become PDF bookmarks. Add a title page, headers, footers and page numbers. |
| 🔍 **[Built-in viewer](docs/GUIDE.md#the-pdf-viewer)** | Bookmarks panel, search, zoom and clickable links. Refreshes when you export again. |
| ⚡ **[Export on save](docs/GUIDE.md#automatically-on-save)** | Keep the PDF up to date without thinking about it. |

<p align="center">
  <img src="images/themes.png" alt="The same document in the five built-in themes">
</p>

## 📖 Common tasks

| I want to… | Do this |
|---|---|
| Export a file | `Ctrl+Alt+P` |
| Choose where to save | Command Palette → **Export to PDF (choose location)…** |
| Convert many files | Select them in the Explorer, right-click → **Convert to PDF** |
| Combine files into one PDF | Select them, or right-click a folder → **Merge into One PDF…** |
| Start a new page | Put `<!-- pagebreak -->` on its own line |
| Change options for one document | Add a [`pdf:` block](docs/GUIDE.md#options-for-a-single-document) at the top |
| Change options for everything | Search the settings for `md-to-pdf` ([all settings](docs/GUIDE.md#settings-reference)) |

![Built-in PDF viewer with bookmarks](images/viewer.png)

To see every feature in one document, export [`examples/feature-showcase.md`](examples/feature-showcase.md).
If something doesn't work, look at [Troubleshooting](docs/GUIDE.md#troubleshooting).

## 🔒 Security

- Scripts inside Markdown (raw `<script>` tags, `onerror=` handlers, …) are blocked while the PDF is
  rendered, and the page can't make network requests from script. A document you convert can't read and
  send away your local files.
- `md-to-pdf.browserPath` can only be set in *user* settings, so a cloned repository's
  `.vscode/settings.json` can't make the extension launch an arbitrary program.
- In [Restricted Mode](https://code.visualstudio.com/docs/editor/workspace-trust), workspace settings can't
  change `browserPath`, `customCss`, or `outputDirectory`.
- Chrome's sandbox stays on. It's only disabled on Linux when VS Code itself runs as root (e.g. in
  containers), where Chrome can't start otherwise.

## 📋 Requirements

- **VS Code** 1.101 or newer
- **Browser:** Chrome, Chromium, Microsoft Edge, or Brave. It's detected automatically, and Chrome is
  downloaded once if none is found.

## 🤝 Contributing

Contributions are welcome! Feel free to open an issue or submit a pull request.

```bash
npm install
npm test              # unit tests, plus PDF and preview tests in real Chrome
npm run test:vscode   # integration tests in a separate VS Code window
npm run lint
npm run build         # bundles out/extension.js (press F5 in VS Code to try it)
```

After changing styles, export `examples/layout-stress.md`: it collects content that is hard to lay out.
New settings and commands must be described in [`docs/GUIDE.md`](docs/GUIDE.md); a test checks this.

See [CHANGELOG.md](CHANGELOG.md) for release notes and [`docs/RELEASING.md`](docs/RELEASING.md) for how to publish.

## 📄 License

[MIT](LICENSE) © Huseyin Kaymak

---

<p align="center">If this extension saves you time, please consider leaving a ⭐ <a href="https://marketplace.visualstudio.com/items?itemName=hsynkmk.Advanced-MD-to-PDF&ssr=false#review-details">review on the Marketplace</a>.</p>
