# User guide

Everything Advanced MD to PDF can do, with examples. New here? Read
[Getting started](#getting-started) and skip to what you need.

- [Getting started](#getting-started)
- [Live preview](#live-preview)
- [Exporting](#exporting)
- [Merging files into one PDF](#merging-files-into-one-pdf)
- [The PDF viewer](#the-pdf-viewer)
- [Writing Markdown for PDF](#writing-markdown-for-pdf)
- [Page layout](#page-layout)
- [Themes and styling](#themes-and-styling)
- [Options for a single document](#options-for-a-single-document)
- [Settings reference](#settings-reference)
- [Troubleshooting](#troubleshooting)

## Getting started

1. Open a Markdown file.
2. Press `Ctrl+Alt+P` (`Cmd+Alt+P` on macOS), or click the PDF icon at the top right of the editor.
3. The PDF opens next to your text and is saved beside the Markdown file.

You need Chrome, Edge, Chromium or Brave. The extension finds it by itself, and downloads Chrome once if
there is none.

To see the result while you write, press `Ctrl+K Ctrl+Alt+V` (`Cmd+K Cmd+Alt+V`) for the
[live preview](#live-preview).

### All commands

Open the Command Palette (`Ctrl+Shift+P`) and type "Advanced MD to PDF".

| Command | What it does | Also available from |
|---|---|---|
| **Convert to PDF** | Exports the current file | `Ctrl+Alt+P`, editor title bar, status bar, right-click menu |
| **Export to PDF (choose location)…** | Asks where to save first | |
| **Open PDF Preview** | Opens the live preview | `Ctrl+K Ctrl+Alt+V`, editor title bar, right-click menu |
| **Convert All Markdown in Folder** | Makes one PDF per file | Right-click a folder |
| **Merge into One PDF…** | Combines files into a single PDF | Right-click selected files or a folder |

## Live preview

The preview shows your document at its real paper size, with the same line wrapping and table widths as the PDF.
Use the toolbar to try another **theme**, **page size** or **orientation**. Exporting from the preview uses
exactly what the toolbar shows.

### Two views

| | Fast view (default) | Exact pages |
|---|---|---|
| Shows | The document as one long sheet, with dashed page guides | The finished PDF, page by page |
| Updates | As you type | Shortly after you stop typing |
| Page breaks | Estimated (marked ≈) | Exact |

Tick **Exact pages** in the toolbar to switch. Write in the fast view, then check the breaks in exact pages
before you export.

### Scrolling together

The editor and the preview scroll together, in both directions and in both views. In exact pages the position is
worked out from your headings, so it is most precise in documents that have some.

**Double-click** a paragraph in the fast view to jump to its line in the editor.

To scroll them separately, turn off `md-to-pdf.preview.scrollSync`.

### Links

Links to `#headings` scroll the preview, links to other Markdown files open in the editor, and web links open in
your browser.

## Exporting

### One file

The PDF is written next to the Markdown file, replacing an older one. To change that:

- `md-to-pdf.outputDirectory` collects PDFs in another folder, for example `${workspaceFolder}/pdf`.
- `md-to-pdf.onFileExists` set to `newFile` keeps older versions and adds a number.
- **Export to PDF (choose location)…** asks every time.

To choose theme, page size and orientation for each export, turn on `md-to-pdf.askOptionsOnConvert`.

### Several files

Select files in the Explorer (`Ctrl`- or `Shift`-click), right-click, and choose **Convert to PDF** for one PDF
per file. Right-click a folder for **Convert All Markdown in Folder**; subfolders are included if
`md-to-pdf.convertFolder.recursive` is on.

### Automatically on save

Turn on `md-to-pdf.exportOnSave` and the PDF is rebuilt each time you save. It works quietly in the status bar,
always replaces the previous PDF, and an open viewer refreshes and keeps its place.

## Merging files into one PDF

Turn a set of chapters or notes into one document:

1. Select the files in the Explorer, or right-click a folder.
2. Choose **Merge into One PDF…**.
3. Put the files in order with the arrows on each row. The × removes a file, and **+** at the top adds more.
4. Press `Enter`, then choose a name.

![Arranging files before merging](../images/merge.png)

Files start in the order you would expect: `README` or `index` first, then `2-setup` before `10-faq`, then
subfolders. The result is one real document:

- Each file starts on a new page, and page numbers run through.
- Links between the files, such as `[Setup](2-setup.md#windows)`, jump to the right page inside the PDF.
- Bookmarks cover all files.
- A clickable contents page comes first. Turn it off with `md-to-pdf.merge.contentsPage`.

**Good to know:** a PDF has one theme and one page setup, so merged PDFs use your settings and ignore `pdf:`
blocks in the individual files. If `md-to-pdf.coverPage` is on, the title is the PDF's file name, and the other
cover details come from the first file.

## The PDF viewer

Exported PDFs open in a viewer inside VS Code.

- **Bookmarks** shows the document's headings; click one to jump there.
- Text can be selected, and searched with `Ctrl+F`.
- **Save** stores a copy. **Print** and **Open** hand the PDF to your default PDF app.
- After a new export the viewer refreshes and keeps your page and zoom.

| Key | Action |
|---|---|
| `Page Up` / `Page Down` | Previous / next page |
| `Home` / `End` | First / last page |
| `Ctrl +` / `Ctrl -`, or `Ctrl` + mouse wheel | Zoom |
| `Ctrl+0` | Fit to width |

It doesn't replace your PDF app for other files. To use it for any PDF, right-click the file and choose
**Open With… → MD to PDF Viewer**. To open exports in your own PDF app instead, set `md-to-pdf.viewer` to
`system`.

## Writing Markdown for PDF

All of GitHub's Markdown works, plus the additions below. [`examples/feature-showcase.md`](../examples/feature-showcase.md)
shows everything in one document.

### Table of contents

Put this on a line of its own:

```markdown
[[toc]]
```

`md-to-pdf.toc.levels` chooses which heading levels are listed.

### Diagrams

````markdown
```mermaid
flowchart LR
    Draft --> Review --> Publish
```
````

If a diagram has a mistake, the preview shows the error in its place, and an export reports it in the log.

### Math

```markdown
Inline $e^{i\pi} + 1 = 0$, or on its own line:

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$
```

### Alerts

```markdown
> [!NOTE]
> Also available: TIP, IMPORTANT, WARNING, CAUTION.
```

### More syntax

| Write | To get |
|---|---|
| `- [ ] open` and `- [x] done` | Task list |
| `text[^1]` and `[^1]: The note.` | Footnote |
| `==marked==` | Highlighted text |
| `H~2~O` and `x^2^` | Subscript and superscript |
| `Term`, then `: Definition` on the next line | Definition list |
| `*[HTML]: HyperText Markup Language` | Abbreviation |
| `:rocket:` | Emoji |
| `<details><summary>Title</summary> … </details>` | Section that is expanded in the PDF |

## Page layout

### Page breaks

Any of these, on a line of its own, starts a new page:

```markdown
<!-- pagebreak -->
\pagebreak
\newpage
```

### Wide and tall content

You normally don't have to do anything:

- **Tables** never run off the page. Columns are sized by their content. If a table is still too wide, long strings
  are wrapped and the text gets smaller. `md-to-pdf.tables.wide` decides which happens first. Very wide tables
  read better in landscape.
- **Long tables** continue on the next page and repeat their header.
- **Images and diagrams** are scaled to fit on one page.
- **Long code lines** wrap, or are scaled down if `md-to-pdf.codeBlocks.wordWrap` is off.

A diagram or image that doesn't fit in the rest of a page moves to the next one, which leaves some space. Give
images a smaller width, for example `<img src="plan.png" width="400">`, or move text around them to close the gap.

### Headers, footers and page numbers

```json
"md-to-pdf.header": { "enabled": true, "template": "{title}" },
"md-to-pdf.footer": { "enabled": true, "template": "<div style='text-align:center'>{pageNumber} / {totalPages}</div>" }
```

You can use `{title}`, `{date}`, `{pageNumber}`, `{totalPages}`, `{filePath}` and HTML with inline styles.

### Cover page

Describe the document in its front matter and turn the cover on:

```yaml
---
title: Annual Report
subtitle: Results and outlook
author: Jane Doe
date: today
pdf:
  cover: true
---
```

Only `title` is needed; without one, the file name is used. `date: today` prints the export date. To add a cover to
every document, turn on `md-to-pdf.coverPage`.

### Bookmarks

Headings become the PDF's bookmarks, shown in the sidebar of Acrobat, browsers and the built-in viewer. The PDF
also gets accessibility tags for screen readers. Both take extra time and space in very long documents (hundreds of
pages); turn off `md-to-pdf.bookmarks` if speed or file size matters more.

## Themes and styling

| Theme | Suits |
|---|---|
| `github-light` | Documentation, READMEs (default) |
| `github-dark` | Reading on screen |
| `academic` | Papers: serif type, justified text |
| `modern-report` | Business reports: navy headings, strong table headers |
| `compact` | Fitting more on each page: small type, tight spacing |

![The built-in themes](../images/themes.png)

### Fonts

```json
"md-to-pdf.fonts": { "body": "Inter, sans-serif", "mono": "JetBrains Mono, monospace", "size": "11pt" }
```

The fonts must be installed on your computer, or loaded by your own CSS.

### Your own CSS

Point `md-to-pdf.customCss` to a file. It is applied after the theme, so it wins:

```css
/* Brand colour */
:root { --color-accent-fg: #b5179e; }
h1, h2 { color: #3a0ca3; }

/* Start every chapter on a new page */
h1:not(:first-child) { break-before: page; }

/* Load a font that is not installed; the path is relative to this CSS file */
@font-face { font-family: "Brand"; src: url("fonts/Brand.woff2"); }
body { font-family: "Brand", sans-serif; }

/* Centre images */
p > img { display: block; margin: 0 auto; }
```

Useful names: `.markdown-alert-note` (and `-tip`, `-warning`, …), `.mermaid`, `.footnotes`, `.cover-title`,
`.merged-contents`, `.language-js`, and `.theme-academic` for rules that apply to one theme.

## Options for a single document

A `pdf:` block in the front matter overrides your settings for that file:

```yaml
---
title: Quarterly Report
pdf:
  theme: modern-report
  format: Letter        # A4, Letter, Legal, A3, A5, A6 or Tabloid
  landscape: true
  margins: 20mm         # or top / right / bottom / left on indented lines
  toc: false            # ignore [[toc]]
  cover: true
---
```

When the same option is set in several places, the first of these wins:

1. The preview toolbar, or the questions asked by `md-to-pdf.askOptionsOnConvert`
2. The document's `pdf:` block
3. Your settings

## Settings reference

Search for "md-to-pdf" in the VS Code settings. Paths can contain `${workspaceFolder}`, `${fileDirname}`,
`${userHome}` and `~`.

### Exporting

| Setting | Default | Description |
|---|---|---|
| `md-to-pdf.openAfterConversion` | `true` | Open the PDF after an export |
| `md-to-pdf.exportOnSave` | `false` | Rebuild the PDF each time the Markdown file is saved |
| `md-to-pdf.askOptionsOnConvert` | `false` | Ask for theme, page size and orientation before each export |
| `md-to-pdf.outputDirectory` | `""` | Folder for PDFs; empty means next to the Markdown file |
| `md-to-pdf.onFileExists` | `"overwrite"` | `overwrite`, or `newFile` to add a number |
| `md-to-pdf.viewer` | `"internal"` | `internal` viewer, or your `system` PDF app |
| `md-to-pdf.convertFolder.recursive` | `false` | Include subfolders when converting a folder |
| `md-to-pdf.merge.contentsPage` | `true` | Start merged PDFs with a contents page |
| `md-to-pdf.bookmarks` | `true` | Add bookmarks and accessibility tags |

### Preview

| Setting | Default | Description |
|---|---|---|
| `md-to-pdf.preview.scrollSync` | `true` | Scroll the preview and the editor together |

### Page

| Setting | Default | Description |
|---|---|---|
| `md-to-pdf.pageFormat` | `"A4"` | `A4`, `Letter`, `Legal`, `A3`, `A5`, `A6` or `Tabloid` |
| `md-to-pdf.landscape` | `false` | Landscape pages |
| `md-to-pdf.margins` | `15mm` each | `top`, `right`, `bottom` and `left` |
| `md-to-pdf.scale` | `1` | Size of all content, from 0.1 to 2 |
| `md-to-pdf.header` | off | Page header, see [above](#headers-footers-and-page-numbers) |
| `md-to-pdf.footer` | off | Page footer |
| `md-to-pdf.coverPage` | `false` | Start with a [cover page](#cover-page) |

### Appearance

| Setting | Default | Description |
|---|---|---|
| `md-to-pdf.theme` | `"github-light"` | One of the [themes](#themes-and-styling) |
| `md-to-pdf.fonts` | `{}` | `body`, `mono` and `size` |
| `md-to-pdf.customCss` | `""` | Path to your own CSS file |
| `md-to-pdf.tables.wide` | `"wrap"` | For wide tables: `wrap` long strings first, or `shrink` the text first |
| `md-to-pdf.codeBlocks.wordWrap` | `true` | Wrap long code lines; when off they are scaled to fit |

### Content

| Setting | Default | Description |
|---|---|---|
| `md-to-pdf.toc.enabled` | `true` | Replace `[[toc]]` with a table of contents |
| `md-to-pdf.toc.levels` | `[1, 2, 3]` | Heading levels listed in it |
| `md-to-pdf.mermaid.enabled` | `true` | Draw Mermaid diagrams |
| `md-to-pdf.mermaid.theme` | `"auto"` | `auto` matches the theme; or `default`, `neutral`, `dark`, `forest` |
| `md-to-pdf.math.enabled` | `true` | Render math |
| `md-to-pdf.alerts.enabled` | `true` | Render GitHub alerts |
| `md-to-pdf.emoji` | `true` | Replace `:emoji:` codes |
| `md-to-pdf.extraSyntax` | `true` | Highlight, sub/superscript, definition lists, abbreviations |
| `md-to-pdf.expandDetails` | `true` | Expand `<details>` sections |
| `md-to-pdf.embedImages` | `true` | Embed local images while rendering |
| `md-to-pdf.linkRenderUrls` | `false` | Print the address after each web link, for paper copies |

### Browser

| Setting | Default | Description |
|---|---|---|
| `md-to-pdf.browserPath` | `""` | Browser to use; empty finds one. User settings only |
| `md-to-pdf.timeout` | `120000` | Time limit for rendering in milliseconds; `0` for none |

## Troubleshooting

The log helps with most problems: open **View → Output** and choose **MD to PDF**. It lists every export with the
time each step took, plus any diagrams or images that failed.

| Problem | What to do |
|---|---|
| "Chrome … not found and automatic download failed" | Install Chrome, Edge, Chromium or Brave, or set `md-to-pdf.browserPath` in your **user** settings. |
| "… is open in another program" | Another app, often Acrobat on Windows, has locked the PDF. Close it there, or choose **Save As…** in the message. |
| An image is missing | The log names the file. Paths are relative to the Markdown file; a leading `/` means the workspace folder. |
| Exports of a huge document are slow | Turn off `md-to-pdf.bookmarks`. If it times out, raise `md-to-pdf.timeout`. |
| The PDF has a gap before a diagram or image | See [Wide and tall content](#wide-and-tall-content). |
| Page breaks differ slightly from the preview | The fast view estimates them. Tick **Exact pages**. |
| Settings are ignored in a new project | In [Restricted Mode](https://code.visualstudio.com/docs/editor/workspace-trust), a workspace can't change `browserPath`, `customCss` or `outputDirectory`. Trust the folder, or use user settings. |
| The font is different in the PDF | Install the font, or load it with `@font-face` in your [own CSS](#your-own-css). |

Still stuck? [Open an issue](https://github.com/hsynkmk/Advanced-MD-to-PDF/issues) with the log and a small example.
