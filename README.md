# Docs+

**Your agent edits the document. You watch it happen.** Docs+ opens documents, presentations and sheets in [Paseo](https://paseo.sh) and updates the page after every save. Markdown and plain text can be edited, too.

![A Word document that grows as it is saved, with new text marked in green](assets/live.gif)

No more switching to an office app and reloading to see what the agent wrote.

- **Live after every save.** Your place and zoom stay as they are.
- **See exactly what changed.** Changed words are green, moved text is blue, and a red mark opens the text that was there before, in Markdown and text files as well. Go from change to change, let the view follow them, or switch the marks off.
- **Answer on the spot.** Select a passage, cells or a slide, write a note, and put your notes into the chat box of an agent, with the place and the quoted text.
- **One viewer for the common formats:** Word, PowerPoint, Excel, Hangul, PDF, OpenDocument, RTF, CSV, Keynote, Pages and Numbers, with search, text selection and page numbers.
- **Write Markdown on the finished page.** Symbols turn into formatting as you type, and blocks can be dragged, turned into others and picked from a **/** menu. Tables can have merged cells, and Mermaid diagrams and images appear in place. Parts that you do not edit keep every byte, and changes that your agent makes at the same time are combined with yours.
- **Search in scanned PDFs.** The text of scanned pages is recognized on your Paseo host.
- **Documents stay with you.** They are drawn on your Paseo host and in the app, and are not sent anywhere else. Only images that a Markdown file links from the internet are fetched, by the host, and you can switch that off. Google's link files open their page in a browser.

![A Hangul document](assets/hangul.png)

All other formats are read-only.

Everything it does, and its limits: [OVERVIEW.md](OVERVIEW.md).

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
| Markdown | [ProseMirror](https://prosemirror.net) and [micromark](https://github.com/micromark/micromark), with [KaTeX](https://katex.org), [Mermaid](https://mermaid.js.org) and [highlight.js](https://highlightjs.org) |
| TXT, Markdown source | [CodeMirror](https://codemirror.net) |

The libraries are included in the repository, with their licences beside them in `server/vendor` and `client/vendor`. Run `npm run vendor` after updating them or changing `engines/`, `frame/`, which holds the editor, or `viewer/`, which compares versions and collects notes. `npm test` checks that the editor keeps files intact and that changes are found.
