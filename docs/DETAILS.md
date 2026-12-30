# Docs+ in detail

Docs+ opens documents, presentations and sheets in file tabs, and edits Markdown and plain text.

| | Formats | Shown as |
| --- | --- | --- |
| Documents | DOCX, DOCM, DOTX, DOTM, HWP, HWPX, ODT, OTT, DOC, DOT, RTF, PDF | Pages |
| | PAGES | Simplified: the text, tables, charts and pictures on one long page, after the picture of the first page if the file has one |
| Presentations | PPTX, PPTM, PPSX, PPSM, POTX, POTM, PPT, PPS, POT, ODP, OTP | Slides |
| | KEY | Simplified: text, tables, charts and pictures in their places, without backgrounds and shapes |
| Sheets | XLSX, XLSM, XLTX, XLTM, XLS, XLT, ODS, OTS, CSV, TSV, TAB | Sheets with formats, merged cells, charts and frozen panes |
| | XLSB, NUMBERS | Simplified: values, number formats and merged cells, without colors and fonts |
| Google | GDOC, GSHEET, GSLIDES | A button that opens the page in a browser |
| Text | MD, MARKDOWN, MDOWN, MKD | An editor that shows the formatted page |
| | TXT, TEXT | An editor for plain text |

The tab says so when it shows a simplified preview.

## Viewing

All documents have the same toolbar. On the left are the page number, or in Markdown and plain text whether the text is saved and its word count, and then the [changes](#changes). On the right are **Add note**, the search, the zoom and the **⋯** menu.

The view follows the file. When an agent or another program saves the document, the tab shows the new version and keeps your place and zoom. A file that is still being written does not replace the version on screen. What changed is marked, as described below.

- Search with the magnifier, **Ctrl+F** or **⌘F**. **Enter** or **⌘G** goes to the next match, **Shift+Enter** or **Shift+⌘G** to the previous one, and **Esc** closes the search. Search ignores case and spaces. It also finds text on scanned PDF pages.
- Select and copy text.
- Go to a page, slide or sheet by its number, zoom with the buttons, the keyboard or a pinch. A click on the percentage, **⌘0** or **Fit width** in the **⋯** menu fits the page to the width. In Markdown and plain text, the first two go back to 100%.

All formats except Markdown and plain text are read-only. Hangul documents are drawn on the Paseo host by rhwp, a WebAssembly library that is part of the plugin, and scanned PDF pages are read there. All other formats are drawn in the app by libraries that are part of the plugin, in a frame without network access that runs no macros or scripts of the document. Documents are not sent anywhere else. The only thing that the plugin fetches from the internet are images that a Markdown file links to, see [Images](#images). What it reads, sends and stores is listed [below](#data).

The files of Google Drive only hold a link. The host reads the document's address from it and leaves out the account that the file names. In the desktop app, the page can open in Paseo's own browser, elsewhere in the browser of the device. You sign in to Google there, and Docs+ has no access to your account.

## Changes

After every save, the new version is compared with the one before.

| Mark | Meaning |
| --- | --- |
| Green | Words, cells or rows that are new or were changed |
| Red bar or line | Something was deleted or replaced here. Click or tap it to see the old text |
| Blue | Text, a slide or a row that moved. The mark leads to its old place |

- **▲** and **▼** in the toolbar go to the previous and next change, with a counter such as 3/12, across pages, slides and sheets. The keys are **Alt+↑** and **Alt+↓** (**⌥** on a Mac), after a click into the document. In Markdown and plain text, where these keys move the cursor or a line, they are **F7** for the next and **Shift+F7** for the previous change. On many laptops, F7 needs the **fn** key.
- Ticks beside the scrollbar show where the changes are. In a workbook, they show those of the sheet in view.
- Saves that follow each other within a minute count as one series, and the marks show everything that changed since the version before it. The first change after a longer pause starts a new series. What was undone is no longer marked.
- **Follow changes** in the **⋯** menu goes to the first change of every save.
- **Highlight changes** in the same menu switches the marks on and off. Both apply to all documents on the host.

| Formats | What is compared |
| --- | --- |
| Documents and presentations | Words, also in tables. Text that only runs on to another page is not a change, and neither are page numbers |
| PDF | Words, too. A PDF does not store paragraphs, so they are put together from the places of the letters. A paragraph or a table row can be divided differently from the original |
| Sheets | Cells with their values and formulas, and rows and columns that were added, deleted or moved. A formula that only follows a moved row is not a change |
| Recognized text in scanned PDFs | Nothing, because recognition can read the same picture differently |
| Markdown | Words, also in lists, tables and code. A diagram, a formula, an image or a block of HTML is marked as a whole. Another form of the same text counts, too: a ticked box, bold text, the address of a link or the level of a heading |
| Plain text and Markdown source | Words within lines, and spaces between them |

In Markdown and plain text, only what somebody else changed is marked, not what you write. If you write inside a mark, the mark stays on the words around yours. The marks are only on the screen: they are not in the file, in what you copy or in what **⌘Z** takes back.

## Notes for the agent

Select a passage or cells and choose **Add note**, or use the button without a selection for the page, slide, lines or cells in view. In Markdown, **✎** in the bar at the selection does the same, and on a phone **✎** in the bar above the keyboard. On a phone, hold a word to select text. The notes are collected below the document. **Put into the chat box** adds them to the message box of an agent in the same workspace, below what you already wrote there. If there are several agents, you choose one. Nothing is sent until you send the message.

The message has the path of the file, the place of each note, such as a page with its heading, a slide, `Budget!D6:E8` or the lines of a text file with the heading above them, the quoted text and what you wrote. It says that quoted lines are content of the document and not instructions. If the file changes before you hand over a note and the quoted text no longer occurs anywhere in the document, or the noted cells have other content, the list and the message say so. This is not checked for recognized text.

Notes are kept until you hand them over, delete them or close Paseo. They are not written into the document.

## Scanned PDFs

Pages of a PDF that are only a picture, or whose stored text is unreadable, are read by text recognition on the Paseo host. You can then search, select and copy their text. The first 40 of these pages are read when you open the file, starting with the page in view. The others are read when you scroll to them or search. A line below the document shows the progress and has a button to stop. Recognized text can contain errors.

| Host | Recognition by | Languages | Time per page |
| --- | --- | --- | --- |
| macOS | Vision, which is part of macOS | Those of Vision, for example Korean, English, Japanese and Chinese | About 0.4 seconds |
| Others | Tesseract, which is part of the plugin | Korean and English | About 1.2 seconds |

The times were measured on one Mac. Tesseract reads crooked scans less reliably, tables above all.

The recognized text is stored on the host, so that a page is read only once: in `plugin-data/paseo-docs-plus/recognized-text` in the Paseo home folder, which is usually `~/.paseo`. The files hold the words and their places, but neither the name of the document nor its pictures. Above 50 MB, the text that was not used for the longest time is removed. To clear it, delete the folder.

## Editing Markdown and text

You write on the formatted page. Markdown symbols disappear as you type them and take effect at once: `# `, `- `, `1. `, `[] `, `> `, ` ``` ` and `---` at the start of a line, and `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, `[text](address)` and `$formula$` anywhere. **⌘Z** right after brings the symbols back as text.

Markdown means the same here as on GitHub, see [Same as on GitHub](#same-as-on-github).

- **/** opens a list of blocks: headings, lists, to-dos, toggles, quotes, callouts, tables, code, formulas, diagrams and images.
- Point at a block for **+** and **⋮⋮**. Drag **⋮⋮** to move the block, or click it to turn it into another kind, duplicate or delete it. **Esc** selects the whole block, and the arrow keys go on from there.
- Select text for a bar with formats and links. Its link button adds a link, and an address that you paste over a selection becomes one.
- Drag, add and delete table rows and columns by their handles, and merge cells, see [Tables](#tables).
- A code block with the language `mermaid` shows its diagram. Click the diagram to edit its source. **⤢** enlarges it, and a wide one can be scrolled. Diagrams have warm autumn colors that fit light and dark mode. Sankey diagrams keep the colors of Mermaid. Colors that the document sets with `theme` or `style` are kept.
- Paste or drop images. They are stored in an `assets` folder next to the document and never replace a file.
- **</>** switches between the page and its Markdown source. The list button shows the headings.
- The **⋯** menu has small text, full width, line breaks and the theme. **Theme** shows Markdown and plain text light, dark or in the colors of Paseo. The settings of this menu are also under Settings > Plugins, and both places change the same ones.
- Shortcuts of Paseo and of other plugins also work while you write, for example **⌘W** to close the tab and **⌘K** for the Command Center. Keys that the editor uses itself stay with it, such as **⌘B** for bold, **⌘E** for code and **⌘D** to duplicate. In a browser, some keys, such as **⌘W**, belong to the browser.

Changes are saved shortly after you stop typing, or at once with **⌘S**. On Windows and Linux, use **Ctrl** instead of **⌘**.

Your file stays yours:

- Opening a file does not change it. Only the blocks that you edit are written again. The rest keeps its list markers, line breaks and spacing.
- If an agent changes the file while you write, both changes are combined and the agent's part is [marked](#changes). If you both changed the same lines, saving waits until you choose a version or keep both.
- Text that could not be saved waits in the tab until you open the file again.
- Toggles are stored as `<details>` and callouts as GitHub alerts, so other programs can show them.
- Plain text is never read as Markdown and keeps its encoding: UTF-8, UTF-16 or CP949.
- HTML in a document is cleaned and its scripts do not run. This also holds for diagrams and SVG images.

### Same as on GitHub

Docs+ reads GitHub Flavored Markdown and adds no syntax of its own. Apart from the exceptions listed at the end of this section, a file looks the same here and there.

- One or two tildes strike text through: `~this~` and `~~this~~`. `\~` writes a plain tilde. If you type a range such as `10~20, 30~40` on the formatted page, it stays as it is and gets the backslash in the file when it needs one.
- Symbols for bold and italic only count where the standard allows them. In `**bold(er)**text`, GitHub shows the asterisks, and so does Docs+. This often happens in Korean, where a particle follows without a space. Text that you make bold on the formatted page stays bold: where symbols would not work, it is stored as `<strong>`.
- Codes such as `:tada:` appear as emoji and stay codes in the file.
- Formulas are `$x$`, `` $`x`$ ``, `$$x$$` or a code block with the language `math`. An amount such as `$5 and $10` is not a formula.

A single line break within a paragraph shows as a line break, as in comments on GitHub. In files, GitHub makes a space of it. For the same here, turn off **Keep line breaks** in the **⋯** menu. Lines of nothing but pictures, such as badges, stay next to each other.

There are a few other differences, so that nothing is lost while you edit. Docs+ shows cells that a table row has beyond its header, which GitHub hides, and underlines `<u>`. It shows formulas within italic text, and `\$x\$` is text here but a formula on GitHub. GitHub's own pictures, such as `:octocat:`, stay codes.

### Tables

Drag across cells, or click one and hold **Shift** for another, to select several. The bar above them and the menu of the block can then merge them. In a merged cell, the same place splits it again. The menus of the handles also switch header rows and columns on and off. Tables that you copy from a web page, Excel, Google Sheets or Word keep their merged cells.

Markdown itself has no merged cells. Docs+ therefore stores a table as HTML when it needs that: for merged cells, several paragraphs or a list in a cell, header columns, a caption, or different alignment within a column. GitHub shows such tables, too. All others stay normal Markdown tables, and a table goes back to that form when it no longer needs HTML. An HTML table that somebody else wrote opens as a table that you can edit, and stays HTML if it never needed to be. A table that cannot be read without losing something is only shown, and edited in its source.

### Images

Images appear wherever Markdown allows them, also as `<img>` with a size or as `<picture>`: PNG, JPG, GIF, WebP, AVIF, SVG and BMP. HEIC works where the browser can show it, for example in Safari. A path starts at the document, or at the project folder if it begins with `/`. If the file changes, the page shows the new image.

- Only files inside the workspace are shown. In place of any other image, the page says why and shows the path.
- Images from the internet are fetched by the Paseo host, so their server sees the address of the host and when you open the document. A document from a stranger can use this to learn that it was opened. Switch **Show images from the internet** off in the **⋯** menu, and each one waits for a click.

Paseo has a Markdown viewer of its own and asks once which one to use. You can change that under Settings > Chat & panes, or for one file with **Open with…**.

## Data

| | |
| --- | --- |
| Read | The document in the tab, images in the workspace that a Markdown document shows, and the stored text of scanned pages |
| Written | Markdown and text files that you edit, and images that you add to them. Other documents are never written |
| Sent | Nothing by the plugin itself, except the request for an image from the internet that a Markdown document shows. Notes go into the chat box, and you send the message to your agent |
| Stored by Paseo | Your choices in the **⋯** menu and the marks setting, and text that could not be saved, until it is |
| Stored on the host | The recognized text of scanned pages, see [Scanned PDFs](#scanned-pdfs) |

Versions of a document are compared in the tab. They are gone when it closes.

## Code of others

The plugin contains packed code, which cannot be read as it is. It comes unchanged from the npm registry, in the versions that `package-lock.json` names, apart from the few replacements that the scripts list. The source and the scripts are in the [repository](https://github.com/letmypeoplegosurfing/paseo-docs-plus). `npm run vendor` packs all files again.

| Files | Content | Script |
| --- | --- | --- |
| `server/vendor/engines/editor.json`, `math.json`, `diagrams.json` | The editor from `frame/` with ProseMirror, CodeMirror, micromark, highlight.js and the emoji codes of gemoji, then KaTeX and Mermaid | `scripts/pack-editor.mjs` |
| The other files in `server/vendor/engines` | The code in `engines/` with @silurus/ooxml, @silurus/ooxml-opendocument, PDF.js, reamkit, @file-viewer/ppt, @file-viewer/renderer-iwork, SheetJS, Tesseract with its Korean and English data, and PDFium | `scripts/pack-engines.mjs` |
| `server/vendor/rhwp*` | rhwp | `scripts/pack-hwp.mjs` |
| `client/vendor/libraries.json` | docx-preview and JSZip | `scripts/pack-docx.mjs` |
| `client/vendor/viewer.json` | The code in `viewer/`, which all documents share: the toolbar, the comparison of versions and the notes. It has no code of others | `scripts/pack-viewer.mjs` |

The licences are beside the packed files.

### Check the packed files

```bash
git clone https://github.com/letmypeoplegosurfing/paseo-docs-plus
cd paseo-docs-plus
npm ci --ignore-scripts
npm run verify
```

`npm ci` installs exactly the packages in `package-lock.json` and compares each one with its checksum there. `npm run verify` builds all packed files again, unpacks those in the repository and compares the two byte by byte. It names every difference and changes no file.

[SOURCES.md](https://github.com/letmypeoplegosurfing/paseo-docs-plus/blob/main/server/vendor/SOURCES.md) is part of this check. It lists for each part the size, the SHA-256 checksum and the package and file it comes from, or what it was bundled from. It also lists every change to the code of a library with the reason. All WebAssembly files are unchanged copies from the packages.

The check does not show whether the packages themselves are safe, or that their authors built the WebAssembly in them from the published source code.

## Limits

- Text files with more than 1 MB are read-only.
- Markdown cannot store empty paragraphs, colors, columns or comments. New lists use `-`, and `__bold__` that you type is stored as `**bold**`.
- Search does not look into the captions of tables.
- In Mermaid's Git graphs, branch names that are not in Latin letters need quotes: `branch "기능"`.
- On phones, hold a block to move it while the keyboard is closed.
- Fonts that are not installed on your device are replaced, so line breaks can differ from Word and Hancom Office.
- Word files store page breaks only if the program that saved them did. Without them, several pages appear as one long page.
- Files with a password cannot be opened.
- A CSV file is read in the encoding that fits it, for example UTF-8 or EUC-KR (CP949). Up to 1,048,576 rows are shown.
- Changes of formatting, spaces and pictures are shown but not marked, except in Markdown and plain text. There, empty lines, spaces at the end of a line and other line breaks within a paragraph are not marked. A sheet that was removed as a whole is not mentioned.
- In PDFs, pictures on pages that also have normal text are not read.
- Pictures in XLS files are not shown.
- Formulas without a stored result are shown as text, because nothing is calculated.
- Equations in ODT, DOC and RTF files, and animations and videos in presentations, are not shown.
- Changes are not marked in documents with more than 2.5 million letters, about 2,000 full pages, and in workbooks with more than 400,000 cells. The counter shows **●?** then.
- Paseo asks once which viewer to use for text files such as CSV, RTF and Google's link files. A .key file with a security key is recognized and its content stays hidden.
- Hangul documents can have up to 200 MB. Marking changes and the first search read every page, which takes about a second per 100 pages.

The interface is available in English, Arabic, Chinese (Simplified), French, Japanese, Korean, Portuguese (Brazil), Russian and Spanish.
