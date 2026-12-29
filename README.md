# Docs+

**Markdown that renders as you type. Reports that show which words your agent changed.** Docs+ is a WYSIWYG Markdown editor and a viewer for Word, Excel, PowerPoint, PDF and Hangul files in [Paseo](https://paseo.sh). It marks what changed after every save.

![A Word report with the changed words in green and the old text of one of them](assets/changes.png)

- **Write Markdown with real-time rendering.** No separate preview pane: symbols turn into formatting as you type, with merged table cells, Mermaid, formulas and images. It follows GitHub's rules, saves on its own, and your agent can edit the same file at the same time.
- **See what changed.** Green is new, blue has moved, and a red mark opens the old text. ▲ 3/12 ▼ takes you from change to change.
- **Point at it.** Select a passage, cells or a slide, write a note, and it goes into the agent's chat box with the place and the quote.
- **Search scans.** Scanned PDF pages become text, read on your own Paseo host.
- **One viewer for the common formats.** Word (DOCX, DOC), Excel (XLSX, XLS, XLSB), PowerPoint (PPTX, PPT), PDF, Hangul (HWP, HWPX), OpenDocument (ODT, ODS, ODP), RTF, CSV, TSV, Keynote, Pages and Numbers. Your documents are not sent anywhere.

![A Markdown page with a to-do list, a diagram and a table with merged cells](assets/markdown.png)

![A Hangul document with its changes marked](assets/hangul.png)

Every feature, shortcut and limit: [Docs+ in detail](docs/DETAILS.md).

## Install

Needs Paseo 0.22.4 or later.

```bash
paseo plugin install letmypeoplegosurfing/docs-plus
```

Plugins are trusted code: the server part runs without a sandbox on the machine of the Paseo daemon.

## Develop

```bash
git clone https://github.com/letmypeoplegosurfing/paseo-docs-plus
cd paseo-docs-plus
npm install
npm run typecheck
paseo plugin install "$PWD"
```

Run `paseo plugin reload paseo-docs-plus` after a change.

## Third-party code

| Formats | Library |
| --- | --- |
| HWP, HWPX | [rhwp](https://www.npmjs.com/package/@rhwp/core) |
| DOCX | [docx-preview](https://www.npmjs.com/package/docx-preview) with [JSZip](https://www.npmjs.com/package/jszip) |
| PPTX, XLSX, ODT, ODP, ODS | [@silurus/ooxml](https://www.npmjs.com/package/@silurus/ooxml) and [@silurus/ooxml-opendocument](https://www.npmjs.com/package/@silurus/ooxml-opendocument) |
| CSV, RTF | Code in `engines/` that turns them into XLSX and DOCX, with [fflate](https://www.npmjs.com/package/fflate) |
| DOC, XLS | [reamkit](https://www.npmjs.com/package/reamkit), which turns them into DOCX and XLSX |
| PPT | [@file-viewer/ppt](https://www.npmjs.com/package/@file-viewer/ppt) |
| PDF | [PDF.js](https://www.npmjs.com/package/pdfjs-dist) |
| Scanned PDF pages, on hosts other than macOS | [Tesseract](https://www.npmjs.com/package/tesseract.js-core) with its [Korean](https://www.npmjs.com/package/@tesseract.js-data/kor) and [English](https://www.npmjs.com/package/@tesseract.js-data/eng) data, and [PDFium](https://www.npmjs.com/package/@embedpdf/pdfium) |
| KEY, PAGES | [@file-viewer/renderer-iwork](https://www.npmjs.com/package/@file-viewer/renderer-iwork) |
| XLSB, NUMBERS | [SheetJS](https://www.npmjs.com/package/@e965/xlsx) |
| Markdown | [ProseMirror](https://prosemirror.net) and [micromark](https://github.com/micromark/micromark), with [KaTeX](https://katex.org), [Mermaid](https://mermaid.js.org), [highlight.js](https://highlightjs.org) and [gemoji](https://github.com/github/gemoji) |
| TXT, Markdown source | [CodeMirror](https://codemirror.net) |

The libraries are included in the repository, with their licences beside them in `server/vendor` and `client/vendor`. Run `npm run vendor` after updating them or changing `engines/`, `frame/`, which holds the editor, or `viewer/`, which has the toolbar, the comparison of versions and the notes. `npm test` checks that the editor keeps files intact and that changes are found.

### Check the packed files

The libraries are compressed and cannot be read as they are. You can check that they come from the npm packages:

```bash
npm ci --ignore-scripts
npm run verify
```

This builds all packed files again and compares them with those in the repository, without changing any. [SOURCES.md](server/vendor/SOURCES.md) lists each part with its package, version and SHA-256 checksum, and every change to the code of a library. It does not show whether the packages themselves are safe, or that their authors built the WebAssembly in them from the published source code.
