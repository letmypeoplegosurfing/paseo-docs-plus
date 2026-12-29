# Where the packed files come from

`npm run vendor` writes this list, and `npm run verify` checks it. The files in `server/vendor` and `client/vendor` are made by the scripts `scripts/pack-*.mjs` from npm packages and from our code in `engines/`, `frame/` and `viewer/`. All of that is in the [repository](https://github.com/letmypeoplegosurfing/paseo-docs-plus). Nothing is downloaded from elsewhere.

To check it, get the repository and run `npm ci --ignore-scripts` and `npm run verify`. npm compares each package with its checksum in `package-lock.json`, and the script builds all packs again and compares the unpacked bytes.

What this does not show: that the packages do what their authors say, and that their compiled files, such as the WebAssembly below, were made from the source code that the authors publish.

Code is bundled with esbuild 0.28.2. All bundles have these options: bundle true, minify true, format iife, globalName engine, target es2022, legalComments none. Other values are named with the bundle.

## WebAssembly

12 modules. Each one has the same bytes as the file in the package.

| Where | Bytes | SHA-256 | File in the package |
| --- | --- | --- | --- |
| `server/vendor/rhwp-wasm.json`, `brotli` | 30,321,619 | `f4540b6d5de9fbcf47174ff0ff80dd104e671848c1f71ed32dd2a10c3d22f003` | `rhwp_bg.wasm` of @rhwp/core 0.9.3 |
| `server/vendor/engines/word.json`, `docx_parser_bg.wasm` | 2,398,720 | `62f2c7a741104992672d59b3c676299951fcc10029889c38d4764d64a53647c8` | `dist/docx_parser_bg.wasm` of @silurus/ooxml 0.91.2 |
| `server/vendor/engines/word.json`, `opendocument_odt_bg.wasm` | 1,275,853 | `d656127485e2fa492fad6d77b7e4e7f38f3d1e47988781f1c17de29600ff5946` | `dist/opendocument_odt_bg.wasm` of @silurus/ooxml-opendocument 0.91.2 |
| `server/vendor/engines/slides.json`, `pptx_parser_bg.wasm` | 2,060,648 | `cff5a3d787f9b35b27420599a4a392eb5e2f5502154f211a3c9032bcc3de2bae` | `dist/pptx_parser_bg.wasm` of @silurus/ooxml 0.91.2 |
| `server/vendor/engines/slides.json`, `opendocument_odp_bg.wasm` | 1,453,343 | `987e763c4b24dd9102304dc8301f5cc855ccd368af26724f99618fca7f471ef2` | `dist/opendocument_odp_bg.wasm` of @silurus/ooxml-opendocument 0.91.2 |
| `server/vendor/engines/sheets.json`, `xlsx_parser_bg.wasm` | 1,989,601 | `48bcb014aebf1ec147cf3e850f285e2ad201b0ef443236e46c323061fe8e6bca` | `dist/xlsx_parser_bg.wasm` of @silurus/ooxml 0.91.2 |
| `server/vendor/engines/sheets.json`, `opendocument_ods_bg.wasm` | 1,477,612 | `6c6133b4c27da8b95ad9723cc633b694c0d8cad0782516dfc232c689f176fcc3` | `dist/opendocument_ods_bg.wasm` of @silurus/ooxml-opendocument 0.91.2 |
| `server/vendor/engines/pdf.json`, `jbig2.wasm` | 103,671 | `466f45c2a61a698152fb5400c27e56ff2ceb73dcb71fde3fc366a502308eaab0` | `wasm/jbig2.wasm` of pdfjs-dist 6.5.438 |
| `server/vendor/engines/pdf.json`, `openjpeg.wasm` | 220,817 | `7ea4b2b04613370ad4e9c1162da750cc88b4b176eac0d0c164b3caff23fc0a46` | `wasm/openjpeg.wasm` of pdfjs-dist 6.5.438 |
| `server/vendor/engines/pdf.json`, `qcms_bg.wasm` | 96,589 | `663d86126d5f5fcb1c61490f94353e2a8375660b8c5498ab3ebab5a34b08800e` | `wasm/qcms_bg.wasm` of pdfjs-dist 6.5.438 |
| `server/vendor/engines/recognition.json`, `pdfium.wasm` | 4,646,932 | `5e4cd023c3dad4a895b3571ca573d3fc51bac6de48360d95283134385b954eaa` | `dist/pdfium.wasm` of @embedpdf/pdfium 2.15.1 |
| `server/vendor/engines/recognition.json`, `tesseract.wasm` | 2,857,601 | `34e8d50cac216427d86bf397d610fdd9f49492539bbcdfbfccc4eda20c810bea` | `tesseract-core-simd-lstm.wasm` of tesseract.js-core 7.0.0 |

No other entry contains a WebAssembly file, neither as bytes nor as base64. Library code in `server/vendor/engines/pdf.json`, `pdf.worker.js` and `server/vendor/engines/recognition.json`, `recognition.js` puts together small modules while it runs: PDF.js for functions in PDF files, and the Emscripten code of PDFium and Tesseract for callbacks.

## Files stored as they are

| File | Bytes | SHA-256 | Origin |
| --- | --- | --- | --- |
| `client/vendor/LICENSE-jszip` | 33,753 | `566c953c6090b1218ca6217dd7359d45dde46581968586dc607d59a78af6a9c4` | Unchanged copy of `LICENSE.markdown` of jszip 3.10.2 |
| `client/vendor/LICENSE-docx-preview` | 11,558 | `8668bf4417d161e4eb4d47d6044526e4914d9eb3c748573d9bb7e87708c1253f` | Unchanged copy of `LICENSE` of docx-preview 0.4.1 |
| `server/vendor/rhwp.js` | 689,476 | `f5fb7848a048c713c2cbf408c3a5d44030a2d30d189286481973ecbf49275594` | `rhwp.js` of @rhwp/core 0.9.3, with change 1 (1 place) |
| `server/vendor/rhwp.d.ts` | 282,544 | `606f459cad574e4c9733ab1734a6546a28423c45612486ba2715dae2db53a53f` | Unchanged copy of `rhwp.d.ts` of @rhwp/core 0.9.3 |
| `server/vendor/LICENSE-rhwp` | 1,072 | `1c3a7d5643b163a3ead4965e1bea33b832caee5bfca265efe42afcd7bc696b5b` | Unchanged copy of `LICENSE` of @rhwp/core 0.9.3 |
| `server/vendor/THIRD_PARTY_LICENSES-rhwp.md` | 35,721 | `cb54c0e6552aee5bfd0da1b359414d3fd582a8bf4a2332861ee5c7cd4bfd9380` | Unchanged copy of `notices/THIRD_PARTY_LICENSES.md` of @rhwp/core 0.9.3 |
| `server/vendor/engines/LICENSES.md` | 150,899 | `93b87d2fbcb76074450a5eb0801507bf6c2f1047edb2650b0f2bebb660b9a757` | The license files of @silurus/ooxml 0.91.2, @silurus/ooxml-opendocument 0.91.2, fflate 0.8.4, @e965/xlsx 0.20.3, reamkit 1.40.1, fast-xml-parser 5.12.1, fast-xml-builder 1.3.4, @nodable/entities 3.1.0, anynum 1.0.1, is-unsafe 2.0.4, path-expression-matcher 1.6.2, strnum 2.5.1, xml-naming 0.3.1, pdfjs-dist 6.5.438, @file-viewer/ppt 1.0.2, @file-viewer/renderer-iwork 3.4.3, @embedpdf/pdfium 2.15.1, tesseract.js-core 7.0.0, @tesseract.js-data/kor 1.0.0, @tesseract.js-data/eng 1.0.0. Two things are left out: the text of the GPL, because JSZip is used under the MIT license, and the licenses of QuickJS and the Liberation fonts, which are not in the packs |
| `server/vendor/engines/LICENSES-editor.md` | 176,977 | `24413ba0faf59c33338d893d2bf3c6fd92b989263898c7e3aa6e6f8b5fe315b8` | The license files of @codemirror/autocomplete 6.20.4, @codemirror/commands 6.11.2, @codemirror/lang-css 6.3.1, @codemirror/lang-html 6.4.12, @codemirror/lang-javascript 6.2.5, @codemirror/lang-markdown 6.5.3, @codemirror/language 6.13.1, @codemirror/search 6.7.3, @codemirror/state 6.7.6, @codemirror/streamparser 6.0.0, @codemirror/view 6.44.5, @lezer/common 1.5.7, @lezer/css 1.3.9, @lezer/highlight 1.2.5, @lezer/html 1.3.14, @lezer/javascript 1.5.8, @lezer/lr 1.4.14, @lezer/markdown 1.8.3, @marijn/find-cluster-break 1.0.4, @mermaid-js/core 13.0.0, @mermaid-js/diagram-agentflow 13.0.0, @mermaid-js/diagram-architecture 13.0.0, @mermaid-js/diagram-block 13.0.0, @mermaid-js/diagram-c4 13.0.0, @mermaid-js/diagram-class 13.0.0, @mermaid-js/diagram-cynefin 13.0.0, @mermaid-js/diagram-er 13.0.0, @mermaid-js/diagram-eventmodeling 13.0.0, @mermaid-js/diagram-flowchart 13.0.0, @mermaid-js/diagram-gantt 13.0.0, @mermaid-js/diagram-gitgraph 13.0.0, @mermaid-js/diagram-info 13.0.0, @mermaid-js/diagram-ishikawa 13.0.0, @mermaid-js/diagram-journey 13.0.0, @mermaid-js/diagram-json 13.0.0, @mermaid-js/diagram-kanban 13.0.0, @mermaid-js/diagram-mindmap 13.0.0, @mermaid-js/diagram-packet 13.0.0, @mermaid-js/diagram-pie 13.0.0, @mermaid-js/diagram-quadrant 13.0.0, @mermaid-js/diagram-radar 13.0.0, @mermaid-js/diagram-railroad 13.0.0, @mermaid-js/diagram-requirement 13.0.0, @mermaid-js/diagram-sankey 13.0.0, @mermaid-js/diagram-sequence 13.0.0, @mermaid-js/diagram-state 13.0.0, @mermaid-js/diagram-timeline 13.0.0, @mermaid-js/diagram-treemap 13.0.0, @mermaid-js/diagram-treeview 13.0.0, @mermaid-js/diagram-usecase 13.0.0, @mermaid-js/diagram-venn 13.0.0, @mermaid-js/diagram-wardley 13.0.0, @mermaid-js/diagram-xychart 13.0.0, @mermaid-js/diagram-zenuml 13.0.0, @mermaid-js/mermaid-base 13.0.0, @mermaid-js/shared 13.0.0, ccount 2.0.1, crelt 1.0.7, decode-named-character-reference 1.3.0, devlop 1.1.0, fault 2.0.1, format 0.2.2, gemoji 8.1.0, highlight.js 11.13.0, katex 0.19.1, longest-streak 3.1.0, markdown-table 3.1.0, mdast-util-find-and-replace 3.0.5, escape-string-regexp 5.0.0, mdast-util-from-markdown 2.1.0, mdast-util-frontmatter 2.0.1, escape-string-regexp 5.0.0, mdast-util-gfm 3.1.0, mdast-util-gfm-autolink-literal 2.1.2, mdast-util-gfm-footnote 2.1.0, mdast-util-gfm-strikethrough 2.0.1, mdast-util-gfm-table 2.0.1, mdast-util-gfm-task-list-item 2.0.1, mdast-util-math 3.0.0, mdast-util-phrasing 4.1.0, mdast-util-to-markdown 2.2.6, mdast-util-to-string 4.0.0, mermaid 13.0.0, micromark 4.0.3, micromark-core-commonmark 2.0.4, micromark-extension-frontmatter 2.0.0, micromark-extension-gfm 3.0.0, micromark-extension-gfm-autolink-literal 2.1.0, micromark-extension-gfm-footnote 2.1.0, micromark-extension-gfm-strikethrough 2.1.0, micromark-extension-gfm-table 2.1.2, micromark-extension-gfm-tagfilter 2.0.0, micromark-extension-gfm-task-list-item 2.1.0, micromark-extension-math 3.1.0, katex 0.16.47, micromark-factory-destination 2.0.1, micromark-factory-label 2.0.1, micromark-factory-space 2.1.0, micromark-factory-title 2.0.1, micromark-factory-whitespace 2.0.1, micromark-util-character 2.1.1, micromark-util-chunked 2.0.1, micromark-util-classify-character 2.0.1, micromark-util-combine-extensions 2.0.1, micromark-util-decode-numeric-character-reference 2.0.2, micromark-util-decode-string 2.0.1, micromark-util-edit-map 1.0.0, micromark-util-encode 2.0.1, micromark-util-html-tag-name 2.0.1, micromark-util-normalize-identifier 2.0.1, micromark-util-resolve-all 2.0.1, micromark-util-sanitize-uri 2.0.1, micromark-util-subtokenize 2.1.0, node-diff3 4.0.0, orderedmap 2.1.1, prosemirror-commands 1.7.3, prosemirror-gapcursor 1.4.1, prosemirror-history 1.5.3, prosemirror-keymap 1.2.3, prosemirror-model 1.26.0, prosemirror-state 1.4.4, prosemirror-tables 1.8.5, prosemirror-transform 1.13.1, prosemirror-view 1.45.0, rope-sequence 1.3.4, style-mod 4.1.5, unist-util-is 6.0.1, unist-util-stringify-position 4.0.0, unist-util-visit 5.2.0, unist-util-visit-parents 6.1.0, w3c-keyname 2.2.8, zwitch 2.0.4. |

## Packed files

### `client/vendor/viewer.json`

A JSON object with the text of the entry. 42,749 bytes, SHA-256 of the file `46b4dd6687336b8211e55218036fb4367c11fcb21b0d7d3b71b1e3f411a0a4ff`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `script` | 41,892 | `47fff674898735bc347c771b2dfeeb27c397b2add0da3b6dd2f077116ccd02c7` | Bundle, see below |

**`script`** is bundled from `viewer/index.ts`.

- Other options: globalName viewer, charset utf8
- Our files: `viewer/align.ts`, `viewer/bar.ts`, `viewer/change-list.ts`, `viewer/compare-sheets.ts`, `viewer/compare.ts`, `viewer/comparer.ts`, `viewer/dom.ts`, `viewer/icons.ts`, `viewer/index.ts`, `viewer/keys.ts`, `viewer/notes.ts`, `viewer/popup.ts`, `viewer/style.ts`
- Packages: none
- Changes to the code: none

### `client/vendor/libraries.json`

A JSON object with the text of the entry. 177,363 bytes, SHA-256 of the file `5d800c8459bb6896c8f10b40cab19dba30a7916bcb34bbffdadafbef3c2f23df`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `script` | 173,267 | `59b742d9b113644b19e6c0c42fa14567c55f9cbec4f64a864a4a495390114448` | `dist/jszip.min.js` of jszip 3.10.2, then `dist/docx-preview.min.js` of docx-preview 0.4.1, with change 2 (1 place) |

### `server/vendor/rhwp-wasm.json`

A JSON object. Its values are the entries, packed with Brotli and written as base64. 10,505,285 bytes, SHA-256 of the file `26f3ade23aa1528a5545d561918be2b71e88b2d2023241271d9ffae5beec0cc1`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `brotli` | 30,321,619 | `f4540b6d5de9fbcf47174ff0ff80dd104e671848c1f71ed32dd2a10c3d22f003` | Unchanged copy of `rhwp_bg.wasm` of @rhwp/core 0.9.3 |

### `server/vendor/engines/word.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 3,288,322 bytes, SHA-256 of the file `0a4004820f29a77582ec2fc25c01fc322c7be1de3414de66477fb2e3f6d4545c`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `engine.js` | 3,063,535 | `7a2ce31afd17e8b97d1d68e8c2f49f8f5f766edaf45107befa29b6aad6ee7318` | Bundle, see below |
| `rtf.js` | 27,701 | `d83e29b98fc6725f7ae77f28276a0944992dde93b22659e45098209d4c634f50` | Bundle, see below |
| `odf.js` | 14,756 | `fde92084ae3fc500e0a843f5f75dce5aaf2c7ccd597cd61999119aa6c4b14fb9` | Bundle, see below |
| `docx_parser_bg.wasm` | 2,398,720 | `62f2c7a741104992672d59b3c676299951fcc10029889c38d4764d64a53647c8` | Unchanged copy of `dist/docx_parser_bg.wasm` of @silurus/ooxml 0.91.2 |
| `docx-source-worker.mjs` | 16,027 | `9f608e7cbc666a8a4393727baae4001a3c8282dc53f8de3d881f4bec1c4e51aa` | Unchanged copy of `dist/docx-source-worker.mjs` of @silurus/ooxml 0.91.2 |
| `opendocument_odt_bg.wasm` | 1,275,853 | `d656127485e2fa492fad6d77b7e4e7f38f3d1e47988781f1c17de29600ff5946` | Unchanged copy of `dist/opendocument_odt_bg.wasm` of @silurus/ooxml-opendocument 0.91.2 |
| `odt-source-module.mjs` | 10,087 | `463fe5bc5cc915e138ac5d044f1518d53f34a07e2fdaa786dc9ac7a6078244fd` | Unchanged copy of `dist/odt-source-module.mjs` of @silurus/ooxml-opendocument 0.91.2 |

**`engine.js`** is bundled from `export { DocxDocument, buildDocxTextLayer } from "@silurus/ooxml/docx"; export { odt } from "@silurus/ooxml-opendocument/odt"; export { chartEx } from "@silurus/ooxml/chart-ex"; export { threeD } from "@silurus/ooxml/three-d"; export { tiff } from "@silurus/ooxml/tiff";`.

- Our files: none
- Packages: @silurus/ooxml 0.91.2, @silurus/ooxml-opendocument 0.91.2
- Changes to the code: change 3 (5 places), change 4 (2 places)
- `IN_PAGE` of `scripts/pack-engines.mjs` is before the bundle, and `return engine;` follows it.

**`rtf.js`** is bundled from `export { convert } from "./engines/rtf.ts";`.

- Our files: `engines/rtf.ts`
- Packages: fflate 0.8.4
- Changes to the code: none
- The function `onmessage` of `scripts/pack-engines.mjs` follows the bundle.

**`odf.js`** is bundled from `export { convert } from "./engines/odf.ts";`.

- Our files: `engines/odf.ts`
- Packages: fflate 0.8.4
- Changes to the code: none
- The function `onmessage` of `scripts/pack-engines.mjs` follows the bundle.

### `server/vendor/engines/slides.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 2,623,254 bytes, SHA-256 of the file `0b7fbe710e6cfa1fd593e594ab45f9fa2e3d39f40b4d36641eaa087c92cd63cc`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `engine.js` | 1,986,879 | `22d8068bcf20516943bc25736fb1359042e13e56c3463a56a16dae4b23d735ed` | Bundle, see below |
| `odf.js` | 14,756 | `fde92084ae3fc500e0a843f5f75dce5aaf2c7ccd597cd61999119aa6c4b14fb9` | Bundle, see below |
| `pptx_parser_bg.wasm` | 2,060,648 | `cff5a3d787f9b35b27420599a4a392eb5e2f5502154f211a3c9032bcc3de2bae` | Unchanged copy of `dist/pptx_parser_bg.wasm` of @silurus/ooxml 0.91.2 |
| `pptx-source-worker.mjs` | 15,806 | `964e45c8c5db1ee5de7ffbe48a8b7df19f9716d1be274e888d0261638b1c4c58` | Unchanged copy of `dist/pptx-source-worker.mjs` of @silurus/ooxml 0.91.2 |
| `opendocument_odp_bg.wasm` | 1,453,343 | `987e763c4b24dd9102304dc8301f5cc855ccd368af26724f99618fca7f471ef2` | Unchanged copy of `dist/opendocument_odp_bg.wasm` of @silurus/ooxml-opendocument 0.91.2 |
| `odp-source-module.mjs` | 10,230 | `31fbfd82d74743f17cb95b5608ff277a135a2f2bff1dcb56cc3b42838080ac1e` | Unchanged copy of `dist/odp-source-module.mjs` of @silurus/ooxml-opendocument 0.91.2 |

**`engine.js`** is bundled from `export { PptxPresentation, buildPptxTextLayer } from "@silurus/ooxml/pptx"; export { odp } from "@silurus/ooxml-opendocument/odp"; export { chartEx } from "@silurus/ooxml/chart-ex"; export { threeD } from "@silurus/ooxml/three-d"; export { tiff } from "@silurus/ooxml/tiff";`.

- Our files: none
- Packages: @silurus/ooxml 0.91.2, @silurus/ooxml-opendocument 0.91.2
- Changes to the code: change 3 (6 places), change 4 (2 places)
- `IN_PAGE` of `scripts/pack-engines.mjs` is before the bundle, and `return engine;` follows it.

**`odf.js`** is bundled from `export { convert } from "./engines/odf.ts";`.

- Our files: `engines/odf.ts`
- Packages: fflate 0.8.4
- Changes to the code: none
- The function `onmessage` of `scripts/pack-engines.mjs` follows the bundle.

### `server/vendor/engines/sheets.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 2,640,012 bytes, SHA-256 of the file `3bbefe2cf5b802cc9bff04a90d09c126f2b6862ba3f129a81f432c128773fe3a`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `engine.js` | 2,044,381 | `7202ee4486a9491a730ce5e966d7b4c83a65d019c6d203399e658f56fcec6a52` | Bundle, see below |
| `table.js` | 19,670 | `02bde67490f4fff541372391b8fe52923e0cfcb2cf8afa60543d74f4ed0d66d0` | Bundle, see below |
| `xlsx_parser_bg.wasm` | 1,989,601 | `48bcb014aebf1ec147cf3e850f285e2ad201b0ef443236e46c323061fe8e6bca` | Unchanged copy of `dist/xlsx_parser_bg.wasm` of @silurus/ooxml 0.91.2 |
| `xlsx-source-worker.mjs` | 18,275 | `e193062bc66088513e4121ba288f4763a3a789c2323552aef3afe8452a9b1c42` | Unchanged copy of `dist/xlsx-source-worker.mjs` of @silurus/ooxml 0.91.2 |
| `opendocument_ods_bg.wasm` | 1,477,612 | `6c6133b4c27da8b95ad9723cc633b694c0d8cad0782516dfc232c689f176fcc3` | Unchanged copy of `dist/opendocument_ods_bg.wasm` of @silurus/ooxml-opendocument 0.91.2 |
| `ods-source-module.mjs` | 10,326 | `27a7dc5c09962ca373d129d3386723dd593c0189fe80492cc2dd7871e965138f` | Unchanged copy of `dist/ods-source-module.mjs` of @silurus/ooxml-opendocument 0.91.2 |

**`engine.js`** is bundled from `export { XlsxViewer, XlsxWorkbook } from "@silurus/ooxml/xlsx"; export { ods } from "@silurus/ooxml-opendocument/ods"; export { chartEx } from "@silurus/ooxml/chart-ex"; export { threeD } from "@silurus/ooxml/three-d"; export { tiff } from "@silurus/ooxml/tiff";`.

- Our files: none
- Packages: @silurus/ooxml 0.91.2, @silurus/ooxml-opendocument 0.91.2
- Changes to the code: change 3 (5 places), change 4 (3 places)
- `IN_PAGE` of `scripts/pack-engines.mjs` is before the bundle, and `return engine;` follows it.

**`table.js`** is bundled from `export { convert } from "./engines/table.ts";`.

- Our files: `engines/decode.ts`, `engines/odf.ts`, `engines/table.ts`
- Packages: fflate 0.8.4
- Changes to the code: none
- The function `onmessage` of `scripts/pack-engines.mjs` follows the bundle.

### `server/vendor/engines/pdf.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 2,304,258 bytes, SHA-256 of the file `a695da7b204f3495bff0c6e7134423f431dd2baaf6ee5e2151a49551bcd31863`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `engine.js` | 503,708 | `2fc286b770549ec460ea7cc7df1b0c544e7bf35ff296dc907f9bcdb2f4ce2fca` | Bundle, see below |
| `pdf.worker.js` | 1,261,579 | `f89907afe0dd1ee9966b43c7a42863526fe3d6f5f3ddcd3d29d485097776f462` | Bundle, see below |
| `FoxitDingbats.pfb` | 29,513 | `845c752392b6c914fb989c75a08b7792b88f542d2499042ef2889f8c814a16ed` | Unchanged copy of `standard_fonts/FoxitDingbats.pfb` of pdfjs-dist 6.5.438 |
| `FoxitSymbol.pfb` | 16,729 | `47967d055530e7357088a08403115425643ec2cdfd6201ba8af0fbd7116c1539` | Unchanged copy of `standard_fonts/FoxitSymbol.pfb` of pdfjs-dist 6.5.438 |
| `jbig2.wasm` | 103,671 | `466f45c2a61a698152fb5400c27e56ff2ceb73dcb71fde3fc366a502308eaab0` | Unchanged copy of `wasm/jbig2.wasm` of pdfjs-dist 6.5.438 |
| `openjpeg.wasm` | 220,817 | `7ea4b2b04613370ad4e9c1162da750cc88b4b176eac0d0c164b3caff23fc0a46` | Unchanged copy of `wasm/openjpeg.wasm` of pdfjs-dist 6.5.438 |
| `qcms_bg.wasm` | 96,589 | `663d86126d5f5fcb1c61490f94353e2a8375660b8c5498ab3ebab5a34b08800e` | Unchanged copy of `wasm/qcms_bg.wasm` of pdfjs-dist 6.5.438 |
| 168 files `*.bcmap` | 1,165,667 | `9882fee8bdf8c993215fb3f67ff97b371dccc2f4888848d2e0d016ddc810937c` (of the list, see below) | Unchanged copies of all `cmaps/*.bcmap` of pdfjs-dist 6.5.438 |

**`engine.js`** is bundled from `export { openPdf, OPS } from "./engines/pdf.mjs";`.

- Our files: `engines/pdf.mjs`
- Packages: pdfjs-dist 6.5.438
- Changes to the code: none
- `IN_PAGE` of `scripts/pack-engines.mjs` is before the bundle, and `return engine;` follows it.

**`pdf.worker.js`** is bundled from `import "pdfjs-dist/legacy/build/pdf.worker.mjs";`.

- Our files: none
- Packages: pdfjs-dist 6.5.438
- Changes to the code: change 5 (1 place)

The checksum of the character maps is the one of the list that this command prints in `node_modules/pdfjs-dist/cmaps`: `LC_ALL=C sh -c 'shasum -a 256 *.bcmap' | shasum -a 256`.

### `server/vendor/engines/office97.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 979,642 bytes, SHA-256 of the file `59a56d8314ddeffbf9c507f373b76c8b06d64ce53259d951afc55e40e7361d70`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `office97.js` | 2,158,366 | `cf12367b556d424582fc042518afa33d2ed28ab960c58b54949907e5da382caf` | Bundle, see below |

**`office97.js`** is bundled from `export { convert } from "./engines/office97.ts";`.

- Our files: `engines/office97.ts`
- Packages: @nodable/entities 3.1.0, anynum 1.0.1, fast-xml-parser 5.12.1, fflate 0.8.4, is-unsafe 2.0.4, path-expression-matcher 1.6.2, reamkit 1.40.1, strnum 2.5.1, xml-naming 0.3.1
- Changes to the code: none
- The function `onmessage` of `scripts/pack-engines.mjs` follows the bundle.

### `server/vendor/engines/spreadsheet.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 215,773 bytes, SHA-256 of the file `1ecad4bc6607c07395578807cc6b152f741e98c59c7d09f587c69d3f2e799a1a`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `spreadsheet.js` | 498,460 | `f7230342594fee9976fdf4123065d6e52b60cd6a39265a0460aeda0b876cee96` | Bundle, see below |

**`spreadsheet.js`** is bundled from `export { convert } from "./engines/spreadsheet.ts";`.

- Our files: `engines/decode.ts`, `engines/spreadsheet.ts`
- Packages: @e965/xlsx 0.20.3
- Changes to the code: change 6 (1 place), change 7 (1 place)
- The function `onmessage` of `scripts/pack-engines.mjs` follows the bundle.

### `server/vendor/engines/ppt.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 109,737 bytes, SHA-256 of the file `3af1441fa7b0bb1cfa2d9d9731c21fe670b628a7401969d580ea1d285f9df13f`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `ppt.js` | 229,529 | `ba8fac15aabdae8e90c0cf89f974276907bcb296093a7d85fb23e8fe88d922bd` | Bundle, see below |

**`ppt.js`** is bundled from `export { convert } from "./engines/ppt.ts";`.

- Our files: `engines/ppt.ts`
- Packages: @file-viewer/ppt 1.0.2
- Changes to the code: none
- The function `onmessage` of `scripts/pack-engines.mjs` follows the bundle.

### `server/vendor/engines/iwork.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 768,411 bytes, SHA-256 of the file `7e0841d0284e2dc9cecc0b805ee3f80f61db4673075cd368e464142c1c3b7306`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `iwork.js` | 4,168,509 | `eab7fd95bb18bec0183e91ed4de10117ecffffeb4d0125c245e7ebe3932da450` | Bundle, see below |

**`iwork.js`** is bundled from `export { convert } from "./engines/iwork.ts";`.

- Our files: `engines/iwork.ts`
- Packages: @file-viewer/renderer-iwork 3.4.3
- Changes to the code: none
- The function `onmessage` of `scripts/pack-engines.mjs` follows the bundle.

### `server/vendor/engines/recognition.json`

A JSON object. Its values are the entries, packed with Brotli and written as base64. 8,832,576 bytes, SHA-256 of the file `89ac590e3601f9ecfe6d993a17924dd40f18a84a41be413df11c1ee25f9d7474`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `recognition.js` | 250,442 | `4878ec31d6aad01e3acc9fc46ab43b9a10181faf8a57576ea5dbca70ae092ac7` | Bundle, see below |
| `pdfium.wasm` | 4,646,932 | `5e4cd023c3dad4a895b3571ca573d3fc51bac6de48360d95283134385b954eaa` | Unchanged copy of `dist/pdfium.wasm` of @embedpdf/pdfium 2.15.1 |
| `tesseract.wasm` | 2,857,601 | `34e8d50cac216427d86bf397d610fdd9f49492539bbcdfbfccc4eda20c810bea` | Unchanged copy of `tesseract-core-simd-lstm.wasm` of tesseract.js-core 7.0.0 |
| `kor.traineddata` | 2,208,378 | `ec1749377d49ac38fb3d3cd05dd5e2a53359d329f359762bc638a81132109992` | Unpacked content of `4.0.0_best_int/kor.traineddata.gz` of @tesseract.js-data/kor 1.0.0 |
| `eng.traineddata` | 5,199,098 | `5dc5d8d640a212c9d6184921ba103b186f50e0fed9ee716c53e6b312b400d747` | Unpacked content of `4.0.0_best_int/eng.traineddata.gz` of @tesseract.js-data/eng 1.0.0 |

**`recognition.js`** is bundled from `import "./engines/recognition.ts";`.

- Other options: platform node, format cjs, globalName none, @embedpdf/pdfium is read from dist/index.cjs
- Our files: `engines/recognition.ts`
- Packages: @embedpdf/pdfium 2.15.1, tesseract.js-core 7.0.0
- Changes to the code: none

### `server/vendor/engines/editor.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 619,928 bytes, SHA-256 of the file `49add950afc28a440d2082ee29f8c241c58eae218385932fa51aebcb15fffeb1`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `engine.js` | 1,386,841 | `88d30debb0073e594f9fc9444b416dd754f918f97674e590af8635596982336f` | Bundle, see below |

**`engine.js`** is bundled from `frame/main.ts`.

- Our files: `frame/changes.ts`, `frame/editor/block-menu.ts`, `frame/editor/block-selection.ts`, `frame/editor/blocks.ts`, `frame/editor/clipboard.ts`, `frame/editor/commands.ts`, `frame/editor/diagram-theme.ts`, `frame/editor/emoji.ts`, `frame/editor/find.ts`, `frame/editor/grid.ts`, `frame/editor/handles.ts`, `frame/editor/highlight.ts`, `frame/editor/input.ts`, `frame/editor/kinds.ts`, `frame/editor/node-views.ts`, `frame/editor/sanitize.ts`, `frame/editor/search-words.ts`, `frame/editor/slash.ts`, `frame/editor/table.ts`, `frame/editor/toolbar.ts`, `frame/editor/visual.ts`, `frame/host.ts`, `frame/main.ts`, `frame/markdown/align.ts`, `frame/markdown/compare.ts`, `frame/markdown/entities.ts`, `frame/markdown/html.ts`, `frame/markdown/lines.ts`, `frame/markdown/links.ts`, `frame/markdown/merge.ts`, `frame/markdown/parse.ts`, `frame/markdown/schema.ts`, `frame/markdown/serialize.ts`, `frame/markdown/syntax.ts`, `frame/plain.ts`, `frame/review.ts`, `frame/rich.ts`, `frame/style.ts`, `frame/sync.ts`, `frame/text-file.ts`, `viewer/align.ts`, `viewer/bar.ts`, `viewer/change-list.ts`, `viewer/compare.ts`, `viewer/comparer.ts`, `viewer/dom.ts`, `viewer/icons.ts`, `viewer/keys.ts`, `viewer/notes.ts`, `viewer/popup.ts`, `viewer/style.ts`
- Packages: @codemirror/autocomplete 6.20.4, @codemirror/commands 6.11.2, @codemirror/lang-css 6.3.1, @codemirror/lang-html 6.4.12, @codemirror/lang-javascript 6.2.5, @codemirror/lang-markdown 6.5.3, @codemirror/language 6.13.1, @codemirror/search 6.7.3, @codemirror/state 6.7.6, @codemirror/view 6.44.5, @lezer/common 1.5.7, @lezer/css 1.3.9, @lezer/highlight 1.2.5, @lezer/html 1.3.14, @lezer/javascript 1.5.8, @lezer/lr 1.4.14, @lezer/markdown 1.8.3, @marijn/find-cluster-break 1.0.4, ccount 2.0.1, crelt 1.0.7, decode-named-character-reference 1.3.0, escape-string-regexp 5.0.0, fault 2.0.1, format 0.2.2, gemoji 8.1.0, highlight.js 11.13.0, mdast-util-find-and-replace 3.0.5, mdast-util-from-markdown 2.1.0, mdast-util-frontmatter 2.0.1, mdast-util-gfm 3.1.0, mdast-util-gfm-autolink-literal 2.1.2, mdast-util-gfm-footnote 2.1.0, mdast-util-gfm-strikethrough 2.0.1, mdast-util-gfm-table 2.0.1, mdast-util-gfm-task-list-item 2.0.1, mdast-util-math 3.0.0, mdast-util-to-string 4.0.0, micromark 4.0.3, micromark-core-commonmark 2.0.4, micromark-extension-frontmatter 2.0.0, micromark-extension-gfm 3.0.0, micromark-extension-gfm-autolink-literal 2.1.0, micromark-extension-gfm-footnote 2.1.0, micromark-extension-gfm-strikethrough 2.1.0, micromark-extension-gfm-table 2.1.2, micromark-extension-gfm-task-list-item 2.1.0, micromark-extension-math 3.1.0, micromark-factory-destination 2.0.1, micromark-factory-label 2.0.1, micromark-factory-space 2.1.0, micromark-factory-title 2.0.1, micromark-factory-whitespace 2.0.1, micromark-util-character 2.1.1, micromark-util-chunked 2.0.1, micromark-util-classify-character 2.0.1, micromark-util-combine-extensions 2.0.1, micromark-util-decode-numeric-character-reference 2.0.2, micromark-util-decode-string 2.0.1, micromark-util-edit-map 1.0.0, micromark-util-html-tag-name 2.0.1, micromark-util-normalize-identifier 2.0.1, micromark-util-resolve-all 2.0.1, micromark-util-subtokenize 2.1.0, node-diff3 4.0.0, orderedmap 2.1.1, prosemirror-commands 1.7.3, prosemirror-gapcursor 1.4.1, prosemirror-history 1.5.3, prosemirror-keymap 1.2.3, prosemirror-model 1.26.0, prosemirror-state 1.4.4, prosemirror-tables 1.8.5, prosemirror-transform 1.13.1, prosemirror-view 1.45.0, rope-sequence 1.3.4, style-mod 4.1.5, unist-util-is 6.0.1, unist-util-stringify-position 4.0.0, unist-util-visit-parents 6.1.0, w3c-keyname 2.2.8
- Changes to the code: none

### `server/vendor/engines/math.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 456,980 bytes, SHA-256 of the file `aa7b643a8637ce87bea4506b693410162a218bf92ef92b0401dafc7e8885ba9a`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `engine.js` | 637,716 | `fa84a3ef5fd54e81e1609732d6155dc46f79daea97b26e9fc6f7c6066583ba4b` | Bundle, see below |

**`engine.js`** is bundled from `export { default } from "katex";`.

- Our files: none
- Packages: katex 0.19.1
- Changes to the code: change 8 (20 places)
- The styles of KaTeX and the code that adds them to the page follow the bundle.

### `server/vendor/engines/diagrams.json`

A JSON object. Its values are the entries, packed with gzip and written as base64. 1,251,056 bytes, SHA-256 of the file `79befe598aca3fb1276e2ffd671cb15519ace864bbf1f288fa49f9d92215270b`.

| Entry | Bytes | SHA-256 of the unpacked bytes | Origin |
| --- | --- | --- | --- |
| `engine.js` | 2,630,291 | `3542a157e9fe14788ced081cf1946cd319ac757147104dab29518b2da5d90d6c` | Bundle, see below |

**`engine.js`** is bundled from `export { default } from "mermaid";`.

- Our files: none
- Packages: @mermaid-js/core 13.0.0, @mermaid-js/diagram-agentflow 13.0.0, @mermaid-js/diagram-architecture 13.0.0, @mermaid-js/diagram-block 13.0.0, @mermaid-js/diagram-c4 13.0.0, @mermaid-js/diagram-class 13.0.0, @mermaid-js/diagram-cynefin 13.0.0, @mermaid-js/diagram-er 13.0.0, @mermaid-js/diagram-eventmodeling 13.0.0, @mermaid-js/diagram-flowchart 13.0.0, @mermaid-js/diagram-gantt 13.0.0, @mermaid-js/diagram-gitgraph 13.0.0, @mermaid-js/diagram-info 13.0.0, @mermaid-js/diagram-ishikawa 13.0.0, @mermaid-js/diagram-journey 13.0.0, @mermaid-js/diagram-json 13.0.0, @mermaid-js/diagram-kanban 13.0.0, @mermaid-js/diagram-mindmap 13.0.0, @mermaid-js/diagram-packet 13.0.0, @mermaid-js/diagram-pie 13.0.0, @mermaid-js/diagram-quadrant 13.0.0, @mermaid-js/diagram-radar 13.0.0, @mermaid-js/diagram-railroad 13.0.0, @mermaid-js/diagram-requirement 13.0.0, @mermaid-js/diagram-sankey 13.0.0, @mermaid-js/diagram-sequence 13.0.0, @mermaid-js/diagram-state 13.0.0, @mermaid-js/diagram-timeline 13.0.0, @mermaid-js/diagram-treemap 13.0.0, @mermaid-js/diagram-treeview 13.0.0, @mermaid-js/diagram-usecase 13.0.0, @mermaid-js/diagram-venn 13.0.0, @mermaid-js/diagram-wardley 13.0.0, @mermaid-js/diagram-xychart 13.0.0, @mermaid-js/diagram-zenuml 13.0.0, @mermaid-js/mermaid-base 13.0.0, @mermaid-js/shared 13.0.0, mermaid 13.0.0
- Changes to the code: none
- The line `return engine.default;` follows the bundle.

## Changes to the code of libraries

The numbers are those from above. Places in files of which no code is in the bundle are not counted.

| Number | Where | Change | Reason |
| --- | --- | --- | --- |
| 1 | `rhwp.js` | `new URL('rhwp_bg.wasm', import.meta.url)` becomes `undefined` | `import.meta` is empty in the CommonJS bundle that Paseo makes. The address is only used to download the WASM file, and the plugin passes its bytes instead. |
| 2 | `dist/jszip.min.js` and `dist/docx-preview.min.js` | The comment `//# sourceMappingURL=` is removed | It names a file that is not in the plugin. |
| 3 | Code of @silurus/ooxml and @silurus/ooxml-opendocument that loads a file beside it | `new URL("name", import.meta.url).href` becomes `"https://in-memory.invalid/name"`, or `moduleUrl("name")` for modules | The files are in the pack and not at an address. `fetch` and `moduleUrl` find them by name, see `IN_PAGE` in `scripts/pack-engines.mjs`. |
| 4 | Code of @silurus/ooxml and @silurus/ooxml-opendocument that starts a worker | The first line of the worker, `URL.revokeObjectURL(import.meta.url);`, becomes the code `IN_WORKER` of `scripts/pack-engines.mjs` | The frame has no network access. The new code answers `fetch` in the worker with files that the page hands over. The old line needs a module worker, and browsers refuse those in a sandboxed frame. |
| 5 | `legacy/build/pdf.worker.mjs` of pdfjs-dist | `if (usePath && path && localFontPath) {` becomes `if (false) {` | PDF.js would ask the network for fonts that the device does not have. |
| 6 | `xlsx.mjs` of @e965/xlsx | `parse_shallow(store[9][0].data)[1].map(` becomes `(parse_shallow(store[9][0].data)[1] ?? []).map(` | SheetJS stops at Numbers files without merged cells or without rows. |
| 7 | `xlsx.mjs` of @e965/xlsx | `_j[1].map(function(pi)` becomes `_j[1]?.map(function(pi)` | SheetJS stops at Numbers files without merged cells or without rows. |
| 8 | `dist/katex.min.css` | The address of each WOFF2 font becomes the font itself, as base64. The same fonts in other formats are left out | The frame has no network access, and every browser of the app reads WOFF2. |

## Packages

154 packages have code, data or license texts in the packs. Some of them already contain code of other projects, which their license files name. The integrity is the checksum of the package file in the npm registry, as in `package-lock.json`.

| Package | Version | Integrity |
| --- | --- | --- |
| @codemirror/autocomplete | 6.20.4 | `sha512-yF8RhOf2SXlg00+qtupzLhrglcas61boqaONiNcbPIebHCpJocpqTBA6dyrtUrQO47hqyTdeob/3XnYilT7TaQ==` |
| @codemirror/commands | 6.11.2 | `sha512-NbH6Q9lmcXvf9s5/mMJIwL2Hjl2NEdsN/dDlezGnaFOQgNZ59dT7ndKUf21/PIjJacD/Ti2Ifi4TsBkO6WHvsg==` |
| @codemirror/lang-css | 6.3.1 | `sha512-kr5fwBGiGtmz6l0LSJIbno9QrifNMUusivHbnA1H6Dmqy4HZFte3UAICix1VuKo0lMPKQr2rqB+0BkKi/S3Ejg==` |
| @codemirror/lang-html | 6.4.12 | `sha512-pw2ReWKUqSkbvh76RAT4NYxiogRu+PWkR2ukAwO9uOgrm8uipkzjtKKtNpyeAQwHOqxEeSvAXZ6vr3AfyB9y/w==` |
| @codemirror/lang-javascript | 6.2.5 | `sha512-zD4e5mS+50htS7F+TYjBPsiIFGanfVqg4HyUz6WNFikgOPf2BgKlx+TQedI1w6n/IqRBVBbBWmGFdLB/7uxO4A==` |
| @codemirror/lang-markdown | 6.5.3 | `sha512-gNfFYi5jS6JkWD5kLW3cXB3g2uMYec9wzjYurMLDHeB0P2Ppc/Qe8UtDv7EBR5BzPQbkaW3/50+7qLtS//1Pqw==` |
| @codemirror/language | 6.13.1 | `sha512-zfvU2r3TyylQLMj/te+5CnQ0rSqZi8B1oTCBbQkagcLW4Xc6imab6qN+pEJhsuNOLaJqiRyBXp9UhWA1DhVvDw==` |
| @codemirror/search | 6.7.3 | `sha512-pD3bONMUhzkg4+cTpk3mkh3UAveJbZ5fhqPlRhYsP7mgBPEGhyy+8aUvy7Nggsc8MlZMkS1SKGzC7iFGh4YkUw==` |
| @codemirror/state | 6.7.6 | `sha512-kAz+AncRtKuIknedxT1bq4XwXv4UowhbkHU1myPrtVb/jZtImWuV5BXzv5vK6i3kYACsdiZiQKFQQ5Mq7elW8w==` |
| @codemirror/streamparser | 6.0.0 | `sha512-JTFPF6xrfjt0mnfGPgzcLiMwYmvIyNaoizp8BYzv8FE8KrT6GBGDZ190rtt+O7Wke3gG/MFHyiY9YGNeimof4w==` |
| @codemirror/view | 6.44.5 | `sha512-mFVeR1A4126S6l/N6kaCLENrbXu3JhLRC1ClR62l1vG8YtS8ACL5YM3WGvIM7SBezmFcrNvBVB+rnThHNM5iJQ==` |
| @e965/xlsx | 0.20.3 | `sha512-703RN/3OdsRD5mtse2HBX7Um7xwaP9tlswEG6svOtjqokXoX7rJdQj7DyabD2I+xk22RgaIIU+R6BHgkpZGB/w==` |
| @embedpdf/pdfium | 2.15.1 | `sha512-qDH4gEkGSQT0iM+07Hpm3LyvoB7PEFbW3Qyk6+LPkEYLJYfHagkHM1OzYlDq2EDOhJRguykTkzdMOT3/w27x5Q==` |
| @file-viewer/ppt | 1.0.2 | `sha512-dyq341piRU3vjeImNwkyb+OWAn26SyUqhFNiOxyrsYfDMTGEZgVdk/AmCxlmbCXeIMGRM2zHdzUUWRBRxfSQdg==` |
| @file-viewer/renderer-iwork | 3.4.3 | `sha512-H23E1GCZALFSKXT9Ip3QwCIc+bVifS2FRrO3tH/ILr/5tUTLnzV34FQ1+ka1gbqA/uLsyvDIiFh3EpdmLHoZuQ==` |
| @lezer/common | 1.5.7 | `sha512-3+3PN+M/3xSjrlQz8/wBPOl+JYGJ+G37ZszHfnhphFwj41qPUPxsz4WEic3ZyVpL23rX1qefaGqz0lA7jGUqwg==` |
| @lezer/css | 1.3.9 | `sha512-ZmzgvTOBdJWGIsY/ItAfN7UW8DV802oZG+jeG6E508SwEzz5YhuAajptpWPICvIyqYAD2+VjMdOS40GgGkyEOQ==` |
| @lezer/highlight | 1.2.5 | `sha512-O1GMVKgtf5YspFaRzpmqkVgMtIk2HG9uMAbH6wdAIdNh3TVzCsch/+cRi+6l2//UGDKe6NB9BW3cvuR5ezMQ0w==` |
| @lezer/html | 1.3.14 | `sha512-eX9cwtLgt4q+C+M0ILnAf83PWkoF4OWijkk7sJmmnHhG/hZNKi4CHS1Fsk2xrvL3LkpaBokNuK7awwyL/Hc6kA==` |
| @lezer/javascript | 1.5.8 | `sha512-iUlrcmNPQNI4oK+a4dQsuswiLrXcUqXH2lWuVSxaRsLyWkQC/sla2qKwQQeiEL/lMDTwGNinQUQwRCvEjkiO8A==` |
| @lezer/lr | 1.4.14 | `sha512-f1RBJ41YrcpBXZZyQ29T47mF0QiMlkyPzmAfjejqBIl4pbtsF2lXMVcxI6KR4JjDvT4Jn3Jl2KlQECP74L8r3Q==` |
| @lezer/markdown | 1.8.3 | `sha512-rI5BN6IpWmigtUPwvWvFck8/nptMhyYshEKCnyponMu8B+lBlt1d9rMbwHm4ejS+wd1fwd6P7hgAWZirfZ1lYg==` |
| @marijn/find-cluster-break | 1.0.4 | `sha512-Wy0V7+SGUjnF9/TkiM1hKVDPj7jKXduPNboMVtHTA8dySMURWqfg/JZ9E2Sq8JgSJmkl7k7Qe9FLeMSrSraWmQ==` |
| @mermaid-js/core | 13.0.0 | `sha512-JRZ3X1hfxN/WOmtM+7eAAFoqOmnPWjti4i6O7csP7YVSVtwETZFMHdtj7uZ+sP1AqbOElO9cPCCPMdF6NZmjmQ==` |
| @mermaid-js/diagram-agentflow | 13.0.0 | `sha512-VG1/bHnw57sURbtGDiVBk7jRIGSLa+rqNQ+xzG5rVt2nO7ZtSDkMvBnayiM+majelac64myn5vACA0XuFqKaBQ==` |
| @mermaid-js/diagram-architecture | 13.0.0 | `sha512-VPQFovSW4MgiHcidN6uhEWONB4Ktsvn459R1CJMqJWRLM+FQr+d+7OvRgIcPShMOfHAJkyIrw608mHcbs1qxWQ==` |
| @mermaid-js/diagram-block | 13.0.0 | `sha512-8982stb8Ibd4x4Vdj/31pqqYzfDMSuZu+hAkvMKEEXklnnpjByE1xHXDt3fGP3TiBgLj/DI9EWHslcBZlOPqmQ==` |
| @mermaid-js/diagram-c4 | 13.0.0 | `sha512-2ArjNS08pQ7qO1pKZY0gRZz18BWDOHfeb8gDAZr5pJdG0PUJVhrx0n5db7n3vCLSfXV+phz+xN4ifdcT4gvt9Q==` |
| @mermaid-js/diagram-class | 13.0.0 | `sha512-69senhdGf7ReXIsk4Bg0lwmUOn/RhJvAUbe65zWPGJR5O6AtEXxNpzKDMjoSUBLnBZonyNmaNqKX3lhqYjPPdg==` |
| @mermaid-js/diagram-cynefin | 13.0.0 | `sha512-/jkXjEbpFX+Om2Tk8Jd33RA807+D4KQiTctcPzuoxySWWO126u/Qhi0eZnJLCCqD8C1r+mjEZrnSBG9zgRmeOg==` |
| @mermaid-js/diagram-er | 13.0.0 | `sha512-4nQNNNWExbCz21m/kZedF1HFGoVDDJplagk4bX7WEDbcaClT04fiLoS4FbZabluv14dfdcmNoNE/dsSs/aMBLA==` |
| @mermaid-js/diagram-eventmodeling | 13.0.0 | `sha512-cnh48se4SUUuhbV1m6lNo5p2TQRftc18lkA9S/SYZ0pxjzJasg9YwgIpE9/5vz0v7lgGSx1oc5hfZ1s/PXLICg==` |
| @mermaid-js/diagram-flowchart | 13.0.0 | `sha512-w9WS/LHDkrxhhnjBHGH7uXi5yt6xu1KYg00HqC6O67mJxYKLmkI1Fc6z2eScwRQ4Sbx3BC0aYy9X8UzdSkjA2w==` |
| @mermaid-js/diagram-gantt | 13.0.0 | `sha512-1uRFgbc6Abu6dMt4B+BYI8sDFWq07oiAW5U7HWWXkLFyxsyx2CPGv8Zwjk0C005q7uhopZAhZ5zRZq+ExPxaIw==` |
| @mermaid-js/diagram-gitgraph | 13.0.0 | `sha512-S44+v3HktyJaQo3zU1etT3cpoRNtVL3a4n9NrnxfR8nfwJbHGAGDBqkhmhbkzoXE67yaKBoxNV1vnITRHNygBA==` |
| @mermaid-js/diagram-info | 13.0.0 | `sha512-QR67gGExsvj51M4pvo1Sk3hUxIqBPhvKZsP0IF/GP3uHV7raCd/VjAiXO4/GerCG6aIsYVcJ4bAw4DesvYSfrg==` |
| @mermaid-js/diagram-ishikawa | 13.0.0 | `sha512-vbwi0YLhxnrIXPoSh02OtTW4QXWbIgfAO1iipZjo9UmRgNHsSbZtu4tgbiC92accxDHGCFcc1HaxTaEiFO6ToQ==` |
| @mermaid-js/diagram-journey | 13.0.0 | `sha512-8nVCp5KQOnLeymdZX6spnVrYTqJm4rzHu2HuE4lyUTVelHgUa7fEfjpqjM5uRkJRuO30E86/aajOqyhc+GfJXA==` |
| @mermaid-js/diagram-json | 13.0.0 | `sha512-+J/08H4UMDO/a4qNVfCepXCdl6dxHQ6ldV0wy8lXLcWHCa/9C/ulVUDQFGDi8Y3bLeXPfG9HwJqYO257Imi8OQ==` |
| @mermaid-js/diagram-kanban | 13.0.0 | `sha512-F3xNKOYjjhYDxctTyZf+ZxIeCUZmj8MJLKTVXYToYQq88pn5dR2wkNSu9Ac5cjRpx2y+8ZoWVowsNKhZ2Jdqtw==` |
| @mermaid-js/diagram-mindmap | 13.0.0 | `sha512-+MJvxCAohHaWkibKMX8HlGOKQeEFC+W+PNt9kZMpBDgTdViKsWDca7UW+DcayMKzMDl3BA24H7h+d9N6mjXXig==` |
| @mermaid-js/diagram-packet | 13.0.0 | `sha512-4L869lldKV6UGv60Thte7qa0iTdQbWAAq5C3kZ6uAY9ulld+uls1mTrgwsQ/Hpw5V9FqT1ZahXpDcOvys3Jnyw==` |
| @mermaid-js/diagram-pie | 13.0.0 | `sha512-K8uqH00Mkz/yCyiYNxjiLQmsA+icwaCdo9RJ1x2kUpQ6+ukrSaAkA6kVinIOp22nY+HZt9w46imiHFloPZZRgA==` |
| @mermaid-js/diagram-quadrant | 13.0.0 | `sha512-ps7atUgZWlcdkd/SLEDnnlF9SE/FhZx8jbvI2cWgR5MhQaUI4YE0uWvO+Cm0jiRHtHlraKXmWs3lP8Q+2wfB6A==` |
| @mermaid-js/diagram-radar | 13.0.0 | `sha512-v83gOEn7wv7Z2vDtsDUNqQcqwTr9TSJ7bXk0IyfUeLm1exD5f+rrHn5sZpDzQA6hh+QoMGaGTc6a8C5xveYHlw==` |
| @mermaid-js/diagram-railroad | 13.0.0 | `sha512-we2/EMdi/Ao+ov5dAwDnegiM118wfZYcNsX3Q+Rld70Zdimmn1xeB+axc/Uh8ayXXHNA5RjncEa8SYLlgQ4xMw==` |
| @mermaid-js/diagram-requirement | 13.0.0 | `sha512-RcxYUR+dGNsHse0LPlsM0GTYaBFblx7H5joUyXPUVfnPZiGpFqnKjDUtYR9SLS+wh6omMyVQ1D6Frmkoq/EnAA==` |
| @mermaid-js/diagram-sankey | 13.0.0 | `sha512-6EKDLzq0PS1g1p83hFP1qsj6cJcfDjBt9/8oCKd39EILRYjU4ds0pFe3+9R6ATOihHWcicuT5XaVbb+lI0rXQQ==` |
| @mermaid-js/diagram-sequence | 13.0.0 | `sha512-M+GgSP2efDB7lbpQ16//KxcPsq8JgTkVyxLd7vF1yeKP/nzhyyvHOsL8ABNqe0lXCfPtR+pA5dNPoFcTUhM34A==` |
| @mermaid-js/diagram-state | 13.0.0 | `sha512-1JFEZv13FoWX8jjaD/bSvYpAsjFHMM3NwxHMMX0PqPEePjJw04Te8J3xSnUsUwaeZrNKuS/S31rnG+0wLOHnGw==` |
| @mermaid-js/diagram-timeline | 13.0.0 | `sha512-ie8SauXukA33QkOn1ZIm0/D42quyz9QxDnrjcALFBWsD8os+G8N+GPRfOSWrR123V+cj+h75eF4GDsc0OVOoug==` |
| @mermaid-js/diagram-treemap | 13.0.0 | `sha512-sBQfJI62PLm0ch2BOToOtD01BkhZmsJ4ONU2SVaaWUvdOcKQWxNjH0B46s+WElpFPsX/6HJpbyOhbQEHqFgfKQ==` |
| @mermaid-js/diagram-treeview | 13.0.0 | `sha512-eAPU1msYZA7xY8yETt2L6Yr2SmvPzl4a/Z5St5EXl0PeZL8zLugfeJqs79KABJgG+ckxgA8/jFb5pOUyOm97Kw==` |
| @mermaid-js/diagram-usecase | 13.0.0 | `sha512-zNvVG8Mde/ju19umDJfk/RnkpcZO6kFjiVhXL+rUGnS3fSS0urm0mbFMt62PhxBXft3C9J/EHZvkTj74prmJ9g==` |
| @mermaid-js/diagram-venn | 13.0.0 | `sha512-cCjSjacDeYAnuODI7XBsevICwUzrfnjM4SzJ8EHIT5MJNMoFan4YiXfMgKVjbTVrwZ9Ydld4Tqg3zwb77Z8dEw==` |
| @mermaid-js/diagram-wardley | 13.0.0 | `sha512-oSykiiPJY12mxHzbge7KhW50ca+DDqEucRNJBSLLd6E3R5zlCwR0Aou7x7KUupxMi0vto0Tw3vyoUq5rr91Eww==` |
| @mermaid-js/diagram-xychart | 13.0.0 | `sha512-VkPxejTHsdFgZhtLg5rG9Oj4tWUtlBeBe1AN+vVYp9SbpEytLOqyje//BYQvUTejA/AEEDElctpWjN3Bw0SVpw==` |
| @mermaid-js/diagram-zenuml | 13.0.0 | `sha512-0IxyAIHM9t1TWwAvrkkSeh1w5YJ092sC4TvZRyHOJ9y3EisppanOUe+w96gr4FquUCyAXLFQ1ZTQmz8hTkkjnA==` |
| @mermaid-js/mermaid-base | 13.0.0 | `sha512-PwJMOTxGztNyocJeGWtWVtny3xnPdWjFK74q+LKk8zOWjjD0n10R00TStRT2AM+Bb9bieRM6axzNrioW/1Yi8A==` |
| @mermaid-js/shared | 13.0.0 | `sha512-6joIC1KFJ4v2GaAFG72ypXk5Ja5oH/HwN51gY7H28+gCb7ZRg91Z7cPDrW0e8QTSsOjXIEMkzDw4vtg1mNm8CQ==` |
| @nodable/entities | 3.1.0 | `sha512-LsS/DjHr+uDM647Gru/cA8+J3a3HfhttwCKLyuoyN7yXTFCxKBtSgMQBvrW9yNPa2/zDRUNuGPaH5QUFoa4arQ==` |
| @rhwp/core | 0.9.3 | `sha512-AHL3lzPGeslybBTwXAqFnc19t2+ZpNe99wQkNNcX67Gs+osT4jFAl0YO0uk742NMqZLQ507OME9CILsavQrW9w==` |
| @silurus/ooxml | 0.91.2 | `sha512-S8CUhBWrWrEcfOOBbmL2SqUbfZkwqiZ8sH4fjgd+TLKp6lAOCFrr0R88lT6RTGf8duwOs7CkdPuTF+8TosrGig==` |
| @silurus/ooxml-opendocument | 0.91.2 | `sha512-9uTSDNyJZlZjxhAQiGbFBscGlFzJTgvIc2WKKYvSh234Qp7eCSduKOAkRi3BB6Y3g5TK3qcSD1Wgc2ntOXT5/g==` |
| @tesseract.js-data/eng | 1.0.0 | `sha512-mbTumm6KQPUHyzTPQaF3ObXYnx0SqqfV2nabqFVQBwD6Kl7PhGSLSzOlfFTWy0P3BjghaSKA2W9GB19Jk+ZcTg==` |
| @tesseract.js-data/kor | 1.0.0 | `sha512-tepYhsYiRJ8E44R27MHxVteEDDLfYQxuvM6u4JlEHcCYqwpefvI5TGzoMgB67kunOvtyEJYtT5zfJ/6R6FVU9w==` |
| anynum | 1.0.1 | `sha512-N6//FLET/tXYNM/F6ABca1oH6fWB+KlTt909Le28WMDBk8oaT4vY17DCrwg2MvmuqUKt3Ni4N5dGJ/EoBgcO6A==` |
| ccount | 2.0.1 | `sha512-eyrF0jiFpY+3drT6383f1qhkbGsLSifNAjA61IUjZjmLCWjItY6LB9ft9YhoDgwfmclB2zhu51Lc7+95b8NRAg==` |
| crelt | 1.0.7 | `sha512-aK6BbWfhf4U/wCcLHKPJl/xa6VkVstRaPywWtMKGwuOLc/wZTyQYuoxgvZnNsBvv7Kg3YTBQYYBCggcviQczuA==` |
| decode-named-character-reference | 1.3.0 | `sha512-GtpQYB283KrPp6nRw50q3U9/VfOutZOe103qlN7BPP6Ad27xYnOIWv4lPzo8HCAL+mMZofJ9KEy30fq6MfaK6Q==` |
| devlop | 1.1.0 | `sha512-RWmIqhcFf1lRYBvNmr7qTNuyCt/7/ns2jbpp1+PalgE/rDQcBT0fioSMUpJ93irlUhC5hrg4cYqe6U+0ImW0rA==` |
| docx-preview | 0.4.1 | `sha512-Dv4g+LeE0swHpPvNC0lAT0YsR5Zq5pAxw7d3vHQ8EChBLgIrqqe9VPL5nVt2HBJap8bEZbXUI0TJob7kBeNU9w==` |
| escape-string-regexp | 5.0.0 | `sha512-/veY75JbMK4j1yjvuUxuVsiS/hr/4iHs9FTT6cgTexxdE0Ly/glccBAkloH/DofkjRbZU3bnoj38mOmhkZ0lHw==` |
| fast-xml-builder | 1.3.4 | `sha512-BKUAe8H4sxOXpBILAojILqaAyQnqHvBRajhRAO+in9Qojq/4Moq4X3r8e29XcU+0rbyohDkflx7K4QZHtB9gpg==` |
| fast-xml-parser | 5.12.1 | `sha512-wR8dO/fx+z8C5exuem1e7BKOWvjsuzvjS/tvA/Xu3Z1zQqJGcXrPzXbcAiaMgp2KjreEROcTkmnnisrcmJ2hYQ==` |
| fault | 2.0.1 | `sha512-WtySTkS4OKev5JtpHXnib4Gxiurzh5NCGvWrFaZ34m6JehfTUhKZvn9njTfw48t6JumVQOmrKqpmGcdwxnhqBQ==` |
| fflate | 0.8.4 | `sha512-31zLjOeUJqsPvFbeH42HtJbWsD1yuoqmx8qkBr34rC7FbWbN8R8wdFydoXLcT2zM+LjOdXZxUQ6e7lcub5vuoQ==` |
| format | 0.2.2 | `sha512-wzsgA6WOq+09wrU1tsJ09udeR/YZRaeArL9e1wPbFg3GG2yDnC2ldKpxs4xunpFF9DgqCqOIra3bc1HWrJ37Ww==` |
| gemoji | 8.1.0 | `sha512-HA4Gx59dw2+tn+UAa7XEV4ufUKI4fH1KgcbenVA9YKSj1QJTT0xh5Mwv5HMFNN3l2OtUe3ZIfuRwSyZS5pLIWw==` |
| highlight.js | 11.13.0 | `sha512-eyn4tCkC3kKevzvqd8cCxa2q32BRvWj9unB3+4X+2O1JYYuet+bOcKi5eSmnj/T4efffovvinVoYZa0qO/PgQw==` |
| is-unsafe | 2.0.4 | `sha512-H9vAIRrT2wGRwuNu3aj9L7RbsMfNT5tFa0UdnXs+hEedXa6Ai8WiXlqdeRsp6KMrH111S+NwyBlYEwDpSgXhlQ==` |
| jszip | 3.10.2 | `sha512-3l+rb15IOWtUhU0H5MFqES/T6Kh7abYwjosBey/vD6hDt8zoEffkSC5Ws5SGtgVw3gBx2NEbhTeSW1+kWkpyTQ==` |
| katex | 0.16.47 | `sha512-Eeo8Ys1doU1z+x8AZsPpQu+p/QcZBI5PeOo7QGQdy2x2m0MU/hYagBbGOmXwr5KVbEfVuWv9LpnQWeehogurjg==` |
| katex | 0.19.1 | `sha512-jG8uKntjSEcm2EpQOh0XturpPuuC9r3Sq5HLHdsFdWZT27E672SF19QEi+of0/YeOy15lDgRhKvr5614uRrEfA==` |
| longest-streak | 3.1.0 | `sha512-9Ri+o0JYgehTaVBBDoMqIl8GXtbWg711O3srftcHhZ0dqnETqLaoIK0x17fUw9rFSlK/0NlsKe0Ahhyl5pXE2g==` |
| markdown-table | 3.1.0 | `sha512-xpeSCdM+B+6P3ncfgaB7FoDbtJ30xAe6Z18TGT7AgXJsHqCElCICZovQqdRMm7kHgpTyYv36EupqewoFFSB8vw==` |
| mdast-util-find-and-replace | 3.0.5 | `sha512-of3wZLEBWpK8mSYy8wmKnwyxfUKjhCkXxGLz45DVBqfcahTP37LscCK+0oAZh+ReZ5OunPDkB2zdGMIxrojLhw==` |
| mdast-util-from-markdown | 2.1.0 | `sha512-KRLgmPaP2H1ul2bpoJkOS+9pAcDAAj9Nu1mqLnh8NLeJG5tlvj42TH80PIGBpROWlRXLk0lDrWNuZCFy/tsB4A==` |
| mdast-util-frontmatter | 2.0.1 | `sha512-LRqI9+wdgC25P0URIJY9vwocIzCcksduHQ9OF2joxQoyTNVduwLAFUzjoopuRJbJAReaKrNQKAZKL3uCMugWJA==` |
| mdast-util-gfm | 3.1.0 | `sha512-0ulfdQOM3ysHhCJ1p06l0b0VKlhU0wuQs3thxZQagjcjPrlFRqY215uZGHHJan9GEAXd9MbfPjFJz+qMkVR6zQ==` |
| mdast-util-gfm-autolink-literal | 2.1.2 | `sha512-rAlbZBGZfv2YRr6lSFGHTN305KkNawOYRRlbldFyPHnTlHJZwlGdzVwyIDvr3fxbhRbmJOSZc06c8H5Fgfu8Ng==` |
| mdast-util-gfm-footnote | 2.1.0 | `sha512-sqpDWlsHn7Ac9GNZQMeUzPQSMzR6Wv0WKRNvQRg0KqHh02fpTz69Qc1QSseNX29bhz1ROIyNyxExfawVKTm1GQ==` |
| mdast-util-gfm-strikethrough | 2.0.1 | `sha512-OuJHqvr455pwu2OaOrir7dbzqs4jlWKOtlu9L6GjcIjjQwNyw02VntQsr/Ek6/A13vgnXfUhBekWRUP1OkNivw==` |
| mdast-util-gfm-table | 2.0.1 | `sha512-fiIjPrAy4kz68/eFbPHhsiWDGHhqUSVoU1XsfLM5DsEPXw7MxgiVVyulUggFRckVWeT1KXQXkg5vm3kv4oMSOA==` |
| mdast-util-gfm-task-list-item | 2.0.1 | `sha512-jXVO1hvB2hs82g1esi7I9nIJDqiijbQLIyH2jDUb5s7jIAZMr/79h0VHSq7XHKTqpLARRm+DDNjduB7S9+6XZA==` |
| mdast-util-math | 3.0.0 | `sha512-Tl9GBNeG/AhJnQM221bJR2HPvLOSnLE/T9cJI9tlc6zwQk2nPk/4f0cHkOdEixQPC/j8UtKDdITswvLAy1OZ1w==` |
| mdast-util-phrasing | 4.1.0 | `sha512-TqICwyvJJpBwvGAMZjj4J2n0X8QWp21b9l0o7eXyVJ25YNWYbJDVIyD1bZXE6WtV6RmKJVYmQAKWa0zWOABz2w==` |
| mdast-util-to-markdown | 2.2.6 | `sha512-GDbyC4afP2aT/HEji0xCZw2EC3rx38tYMXPPM9nMPEVd9VF1876GjqxxIgne6IwrmywDRbMv4p1+uBNrmmAROA==` |
| mdast-util-to-string | 4.0.0 | `sha512-0H44vDimn51F0YwvxSJSm0eCDOJTRlmN0R1yBh4HLj9wiV1Dn0QoXGbvFAWj2hSItVTlCmBF1hqKlIyUBVFLPg==` |
| mermaid | 13.0.0 | `sha512-0Uk8PJOpT+swi1Pl+tuja0rpeBFNpC8KXNQwFqyBvggxR3ywmM6fA4JJDSJCTjFvPHSjlly7dsuedjHZR4GGIQ==` |
| micromark | 4.0.3 | `sha512-oGYfQzHSG5dOMovQcJ3fyTmZlWAWpi0XA0sJwJs+i6OT88o1+Jtw/8z0CmdowSLxGhhFK89rQ/oXph/wN02PNw==` |
| micromark-core-commonmark | 2.0.4 | `sha512-wxEeE8v8XVvOrxn1TZj74qYhAtTQsSqufHVS3uNVyT1MupXxhyaHk8/9xDNPh9BmL77QNDgWTkZ3RsYHB2ry7w==` |
| micromark-extension-frontmatter | 2.0.0 | `sha512-C4AkuM3dA58cgZha7zVnuVxBhDsbttIMiytjgsM2XbHAB2faRVaHRle40558FBN+DJcrLNCoqG5mlrpdU4cRtg==` |
| micromark-extension-gfm | 3.0.0 | `sha512-vsKArQsicm7t0z2GugkCKtZehqUm31oeGBV/KVSorWSy8ZlNAv7ytjFhvaryUiCUJYqs+NoE6AFhpQvBTM6Q4w==` |
| micromark-extension-gfm-autolink-literal | 2.1.0 | `sha512-oOg7knzhicgQ3t4QCjCWgTmfNhvQbDDnJeVu9v81r7NltNCVmhPy1fJRX27pISafdjL+SVc4d3l48Gb6pbRypw==` |
| micromark-extension-gfm-footnote | 2.1.0 | `sha512-/yPhxI1ntnDNsiHtzLKYnE3vf9JZ6cAisqVDauhp4CEHxlb4uoOTxOCJ+9s51bIB8U1N1FJ1RXOKTIlD5B/gqw==` |
| micromark-extension-gfm-strikethrough | 2.1.0 | `sha512-ADVjpOOkjz1hhkZLlBiYA9cR2Anf8F4HqZUO6e5eDcPQd0Txw5fxLzzxnEkSkfnD0wziSGiv7sYhk/ktvbf1uw==` |
| micromark-extension-gfm-table | 2.1.2 | `sha512-pRzm4kDTu0MjlmBkxmS9yYhw60nncfcEwu9NNdPFSQEFXS95ZKyIIyTSHu/o3ReBUrLKYEq+7YaXCRn/bPB4MA==` |
| micromark-extension-gfm-tagfilter | 2.0.0 | `sha512-xHlTOmuCSotIA8TW1mDIM6X2O1SiX5P9IuDtqGonFhEK0qgRI4yeC6vMxEV2dgyr2TiD+2PQ10o+cOhdVAcwfg==` |
| micromark-extension-gfm-task-list-item | 2.1.0 | `sha512-qIBZhqxqI6fjLDYFTBIa4eivDMnP+OZqsNwmQ3xNLE4Cxwc+zfQEfbs6tzAo2Hjq+bh6q5F+Z8/cksrLFYWQQw==` |
| micromark-extension-math | 3.1.0 | `sha512-lvEqd+fHjATVs+2v/8kg9i5Q0AP2k85H0WUOwpIVvUML8BapsMvh1XAogmQjOCsLpoKRCVQqEkQBB3NhVBcsOg==` |
| micromark-factory-destination | 2.0.1 | `sha512-Xe6rDdJlkmbFRExpTOmRj9N3MaWmbAgdpSrBQvCFqhezUn4AHqJHbaEnfbVYYiexVSs//tqOdY/DxhjdCiJnIA==` |
| micromark-factory-label | 2.0.1 | `sha512-VFMekyQExqIW7xIChcXn4ok29YE3rnuyveW3wZQWWqF4Nv9Wk5rgJ99KzPvHjkmPXF93FXIbBp6YdW3t71/7Vg==` |
| micromark-factory-space | 2.1.0 | `sha512-fS8hnLIjnjvdQIj39Geug8wWsR0HrYZ43KShKxNfwT7t2LOHo/LbWZEzEaSOjwtjdCsjoE6syHhonEzW0zv0+Q==` |
| micromark-factory-title | 2.0.1 | `sha512-5bZ+3CjhAd9eChYTHsjy6TGxpOFSKgKKJPJxr293jTbfry2KDoWkhBb6TcPVB4NmzaPhMs1Frm9AZH7OD4Cjzw==` |
| micromark-factory-whitespace | 2.0.1 | `sha512-Ob0nuZ3PKt/n0hORHyvoD9uZhr+Za8sFoP+OnMcnWK5lngSzALgQYKMr9RJVOWLqQYuyn6ulqGWSXdwf6F80lQ==` |
| micromark-util-character | 2.1.1 | `sha512-wv8tdUTJ3thSFFFJKtpYKOYiGP2+v96Hvk4Tu8KpCAsTMs6yi+nVmGh1syvSCsaxz45J6Jbw+9DD6g97+NV67Q==` |
| micromark-util-chunked | 2.0.1 | `sha512-QUNFEOPELfmvv+4xiNg2sRYeS/P84pTW0TCgP5zc9FpXetHY0ab7SxKyAQCNCc1eK0459uoLI1y5oO5Vc1dbhA==` |
| micromark-util-classify-character | 2.0.1 | `sha512-K0kHzM6afW/MbeWYWLjoHQv1sgg2Q9EccHEDzSkxiP/EaagNzCm7T/WMKZ3rjMbvIpvBiZgwR3dKMygtA4mG1Q==` |
| micromark-util-combine-extensions | 2.0.1 | `sha512-OnAnH8Ujmy59JcyZw8JSbK9cGpdVY44NKgSM7E9Eh7DiLS2E9RNQf0dONaGDzEG9yjEl5hcqeIsj4hfRkLH/Bg==` |
| micromark-util-decode-numeric-character-reference | 2.0.2 | `sha512-ccUbYk6CwVdkmCQMyr64dXz42EfHGkPQlBj5p7YVGzq8I7CtjXZJrubAYezf7Rp+bjPseiROqe7G6foFd+lEuw==` |
| micromark-util-decode-string | 2.0.1 | `sha512-nDV/77Fj6eH1ynwscYTOsbK7rR//Uj0bZXBwJZRfaLEJ1iGBR6kIfNmlNqaqJf649EP0F3NWNdeJi03elllNUQ==` |
| micromark-util-edit-map | 1.0.0 | `sha512-Pa2ljlsEL6sVwFaYeyrOLSYbQt73JvGbPOYFq+9AElXiSnfI5Q4465RRZ1sHv7lDjDOnGRDDaqPXqClqWK/q1Q==` |
| micromark-util-encode | 2.0.1 | `sha512-c3cVx2y4KqUnwopcO9b/SCdo2O67LwJJ/UyqGfbigahfegL9myoEFoDYZgkT7f36T0bLrM9hZTAaAyH+PCAXjw==` |
| micromark-util-html-tag-name | 2.0.1 | `sha512-2cNEiYDhCWKI+Gs9T0Tiysk136SnR13hhO8yW6BGNyhOC4qYFnwF1nKfD3HFAIXA5c45RrIG1ub11GiXeYd1xA==` |
| micromark-util-normalize-identifier | 2.0.1 | `sha512-sxPqmo70LyARJs0w2UclACPUUEqltCkJ6PhKdMIDuJ3gSf/Q+/GIe3WKl0Ijb/GyH9lOpUkRAO2wp0GVkLvS9Q==` |
| micromark-util-resolve-all | 2.0.1 | `sha512-VdQyxFWFT2/FGJgwQnJYbe1jjQoNTS4RjglmSjTUlpUMa95Htx9NHeYW4rGDJzbjvCsl9eLjMQwGeElsqmzcHg==` |
| micromark-util-sanitize-uri | 2.0.1 | `sha512-9N9IomZ/YuGGZZmQec1MbgxtlgougxTodVwDzzEouPKo3qFWvymFHWcnDi2vzV1ff6kas9ucW+o3yzJK9YB1AQ==` |
| micromark-util-subtokenize | 2.1.0 | `sha512-XQLu552iSctvnEcgXw6+Sx75GflAPNED1qx7eBJ+wydBb2KCbRZe+NwvIEEMM83uml1+2WSXpBAcp9IUCgCYWA==` |
| node-diff3 | 4.0.0 | `sha512-U6ROYD85/70rtvHRa3mmB2PUHNT9R+K3Oo5WLnCtVl3aZ2GPY+lgB+vrIfwy5P/fr+Avng+loYDgk+MglPgwMQ==` |
| orderedmap | 2.1.1 | `sha512-TvAWxi0nDe1j/rtMcWcIj94+Ffe6n7zhow33h40SKxmsmozs6dz/e+EajymfoFcHd7sxNn8yHM8839uixMOV6g==` |
| path-expression-matcher | 1.6.2 | `sha512-enSlaiat05iasnzmgNxRj8reFdj3puY2QpNgP1aPIaVfT6nn9ICuPoFlKHk8EN22HcwewshO+mN2DGbkCEOtqQ==` |
| pdfjs-dist | 6.5.438 | `sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==` |
| prosemirror-commands | 1.7.3 | `sha512-0qasJJL5b8qa12ofih8FNsEHHGND83CxKHTYqnkyBB0jZXyeoZCnknJW/TjSs9Tv3l5aHWTnCaPeYI8BdpCIJQ==` |
| prosemirror-gapcursor | 1.4.1 | `sha512-pMdYaEnjNMSwl11yjEGtgTmLkR08m/Vl+Jj443167p9eB3HVQKhYCc4gmHVDsLPODfZfjr/MmirsdyZziXbQKw==` |
| prosemirror-history | 1.5.3 | `sha512-eVxyydMxDLDud1kfuLjv6TgNeu0gsjoSSZC88gRlZezUblmfhOjPPBI2Xe26619EwlO/0vdeeyio7DQTXj8GrA==` |
| prosemirror-keymap | 1.2.3 | `sha512-4HucRlpiLd1IPQQXNqeo81BGtkY8Ai5smHhKW9jjPKRc2wQIxksg7Hl1tTI2IfT2B/LgX6bfYvXxEpJl7aKYKw==` |
| prosemirror-model | 1.26.0 | `sha512-nCbqZZj862Szny6XpxDHRObBxENtGAX598t0bOecSJA0HznoeQ3fDRJAWZ2HYzdydexnnYgJBVBk9h9qLPCz1Q==` |
| prosemirror-state | 1.4.4 | `sha512-6jiYHH2CIGbCfnxdHbXZ12gySFY/fz/ulZE333G6bPqIZ4F+TXo9ifiR86nAHpWnfoNjOb3o5ESi7J8Uz1jXHw==` |
| prosemirror-tables | 1.8.5 | `sha512-V/0cDCsHKHe/tfWkeCmthNUcEp1IVO3p6vwN8XtwE9PZQLAZJigbw3QoraAdfJPir4NKJtNvOB8oYGKRl+t0Dw==` |
| prosemirror-transform | 1.13.1 | `sha512-51Zo6e7ZdZw6VQh1TS3HMHgEbUWmEDm8bXsytl8ZEIGy2yffhHHd6ztB6RP43KXMC+jWCXuZFqOJurty2A8eFw==` |
| prosemirror-view | 1.45.0 | `sha512-QjM9xIIls7k/76hKTsXowdUw+YiJLWhSkcjrDIJw6EQre/8zpF1Ni3iRBRqP56nI0QemZNlAECucdqtmeglQ1A==` |
| reamkit | 1.40.1 | `sha512-1iEsfvlMRe+jNUHu2sxuAcuvjypxVdXVgle0ta5O2xnVzPmFZyAZ2BrqrsEdpfsLzHYPUtm42oBWkv15DL/uZQ==` |
| rope-sequence | 1.3.4 | `sha512-UT5EDe2cu2E/6O4igUr5PSFs23nvvukicWHx6GnOPlHAiiYbzNuCRQCuiUdHJQcqKalLKlrYJnjY0ySGsXNQXQ==` |
| strnum | 2.5.1 | `sha512-UM4nTLWzQiDBseVxUGxN0wJzIk0UU89Qi7pKXz9qISo+lhviJikTuikBsK/oFRlpvYHvSdz0TVoLyQ+sEpYwxA==` |
| style-mod | 4.1.5 | `sha512-WQ2llCZa9sZSkJA+aOwpg5DkfbAXFKGh//t3MRTBeruFiSBC+GXUmbBzrw3bXyboCWAbtCW9InDfBsXrRD/rAg==` |
| tesseract.js-core | 7.0.0 | `sha512-WnNH518NzmbSq9zgTPeoF8c+xmilS8rFIl1YKbk/ptuuc7p6cLNELNuPAzcmsYw450ca6bLa8j3t0VAtq435Vw==` |
| unist-util-is | 6.0.1 | `sha512-LsiILbtBETkDz8I9p1dQ0uyRUWuaQzd/cuEeS1hoRSyW5E5XGmTzlwY1OrNzzakGowI9Dr/I8HVaw4hTtnxy8g==` |
| unist-util-stringify-position | 4.0.0 | `sha512-0ASV06AAoKCDkS2+xw5RXJywruurpbC4JZSm7nr7MOt1ojAzvyyaO+UxZf18j8FCF6kmzCZKcAgN/yu2gm2XgQ==` |
| unist-util-visit | 5.2.0 | `sha512-fpsYs/VVoZxfGY9/j3FQpZmN8wdLJaV1Pt38AaJNZu9uKIHcFU3halCdBveEq1HGKO1OEfJY65w1zvoFV1b3qQ==` |
| unist-util-visit-parents | 6.1.0 | `sha512-vKXxz6O38sKDj1mtx/k2cWvkkFBuYGx6uGrlzBkVeWCRF/F8sdI0j3Wbkz/5rVNRRuVc8UrgRdbCxNhmYXgP3w==` |
| w3c-keyname | 2.2.8 | `sha512-dpojBhNsCNN7T82Tm7k26A6G9ML3NkhDsnw9n/eoxSRlVBB4CEtIQ/KTCLI2Fwf3ataSXRhYFkQi3SlnFwPvPQ==` |
| xml-naming | 0.3.1 | `sha512-EJ9yNAfjrIz2z7chbVlj4CD3HkPxXNPD6U6LzhKEfIFlRmEHtl7CN6C0qdPGL4hplTuj2wePPgIZN8aklE/2Og==` |
| zwitch | 2.0.4 | `sha512-bXE4cR/kVZhKZX/RjPEflHaKVhUVl85noU3v6b8apfQEc1x4A+zBxjZ4lN8LqGd6WZ3dl98pY4o717VFmoPp+A==` |
