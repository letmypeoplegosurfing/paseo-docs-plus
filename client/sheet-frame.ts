export const SHEET_STYLE = `
#scroll { overflow: hidden; }
#pages { display: block; width: 100%; height: 100%; min-width: 0; padding: 0; position: relative; }
.sheets { position: absolute; inset: 0; }
.marks { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }`;

/**
 * Sheets of a workbook instead of pages. The viewer's functions for zoom, places, search and
 * changes work with pages, so the functions of the same name here replace them.
 *
 * It needs `prepare(bytes)`, see engine-frame.ts.
 */
export const SHEET_SCRIPT = `
const LIMITS = { maxRows: 1_048_576, maxCells: 8_000_000, maxOwnedUtf8Bytes: 500_000_000, maxJsonBytes: 1_500_000_000 };
let sheetView = null;
let workbook = null;
let sheets = [];
let latest = 0;
/** The texts of all cells, see viewer/compare-sheets.ts. */
let cells = new Map();
/** The number of rows of each sheet, to tell how far down a change is. */
let lengths = new Map();
let overlay = null;
fitted = false;

function applyZoom(next) {
  zoom = Math.min(4, Math.max(0.25, next));
  sheetView?.setScale(zoom);
  showZoom();
}
function showZoom() {
  if (sheetView) zoom = sheetView.getScale();
  bar.showZoom(zoom);
  markChanges();
}
function fit() {
  sheetView?.fitWidth();
  showZoom();
}
function currentPage() { return Math.max(0, sheets.indexOf(sheetView?.sheetIndex ?? 0)); }
async function goTo(index) {
  await sheetView?.goToSheet(sheets[Math.min(sheets.length - 1, Math.max(0, index))]);
}
function resetSearch() {
  search = noSearch;
  sheetView?.clearFind();
  bar.showMatches("");
}
function hasSelection() { return false; }
async function find(direction) {
  const query = bar.query.value.trim();
  if (!query || !sheetView) return resetSearch();
  if (query !== search.query) {
    const started = { query, total: 0, isCounting: true };
    search = started;
    bar.showMatches("…");
    const { length } = await sheetView.findText(query);
    if (search !== started) return;
    search = { query, total: length };
  } else if (search.isCounting) return;
  const active = search;
  const match = !search.total || !direction ? null : await (direction > 0 ? sheetView.findNext() : sheetView.findPrev());
  if (search !== active) return;
  bar.showMatches((match ? match.matchIndex + 1 : 0) + "/" + search.total);
  showNumber();
}

function versionKind() { return "sheets"; }
/** The tabs are below the cells. */
function heightOfView() { return overlay?.offsetHeight ?? 0; }
/** The cells of all sheets by row, see viewer/compare-sheets.ts. */
async function readVersion() {
  const source = workbook;
  const all = new Map();
  for (const index of sheets) {
    const sheet = await source.getWorksheet(index);
    if (source !== workbook) return null;
    const rows = new Map();
    for (const { index: row, cells } of sheet.rows) {
      const texts = new Map();
      for (const cell of cells) {
        const text = source.cellText(sheet, cell);
        // Without a stored result, the text is the formula itself.
        if (cell.formula) texts.set(cell.col, (text === "=" + cell.formula ? "" : text) + viewer.FORMULA + cell.formula);
        else if (text) texts.set(cell.col, text);
      }
      if (texts.size) rows.set(row, texts);
    }
    all.set(source.sheetNames[index], rows);
    await new Promise((resolve) => setTimeout(resolve));
  }
  return all;
}
function setChanges(found, version) {
  changes = found;
  cells = version;
  lengths = new Map([...version].map(([name, rows]) => [name, Math.max(1, ...rows.keys())]));
  markChanges();
}
const sheetName = () => workbook.sheetNames[sheetView.sheetIndex];
function ticksOf() {
  return changes.map(({ kind, sheet, row }) =>
    ({ kind, at: sheet === sheetName() ? (row - 1) / lengths.get(sheet) : undefined }));
}
/** The names of rows and columns are above the cells. */
const HEADERS = { width: 50, height: 22 };
/** Rows and columns that are gone have no size, so their place is a line between two others. */
function boxOfCells({ row, col, rows, cols }) {
  const first = sheetView.getCellViewportRect({ row, col });
  const last = sheetView.getCellViewportRect({ row: row + Math.max(1, rows) - 1, col: col + Math.max(1, cols) - 1 });
  if (!first || !last) return null;
  const { width, height } = overlay.getBoundingClientRect();
  const left = Math.max(HEADERS.width, first.x);
  const top = Math.max(HEADERS.height, first.y);
  const right = Math.min(width, cols ? last.x + last.width : first.x + 3);
  const bottom = Math.min(height, rows ? last.y + last.height : first.y + 3);
  return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
}
function markChanges() {
  if (!overlay) return;
  // The tabs are below the cells, which are the largest picture.
  const heights = [...container.querySelectorAll("canvas")].map((canvas) => canvas.offsetHeight);
  overlay.style.height = Math.max(0, ...heights) + "px";
  const marks = [];
  const place = (node, box) => {
    for (const [name, value] of Object.entries(box)) node.style[name] = value + "px";
    marks.push(node);
  };
  for (const [index, change] of changes.entries()) {
    if (change.sheet !== sheetName()) continue;
    const isCurrent = index === list.current;
    if (!highlighting && !isCurrent) continue;
    const box = boxOfCells(change);
    if (!box) continue;
    const { kind, old, from, rows, cols } = change;
    if (rows && cols) {
      if (highlighting) place(viewer.element("div", "mark " + (kind === "moved" || kind === "deleted" ? kind : "changes")), box);
      if (isCurrent) place(viewer.element("div", "mark current"), box);
    }
    if (!highlighting || (old === undefined && !from)) continue;
    const mark = viewer.button("old-mark" + (from ? " moved" : ""), titleOf(change), "", () => openPopup(index));
    place(mark, rows && cols ? { ...box, width: 3 } : box);
  }
  overlay.replaceChildren(...marks);
}
function titleOf({ kind, from, rows, cols }) {
  if (from) return LABELS.movedRow.replace("{{row}}", from.row);
  if (kind !== "deleted") return LABELS.textBefore;
  return !rows ? LABELS.deletedRows : !cols ? LABELS.deletedColumn : LABELS.deletedText;
}
function openPopup(index) {
  const shown = changes;
  popup.show(() => {
    const box = shown === changes && changes[index].sheet === sheetName() && boxOfCells(changes[index]);
    const view = overlay.getBoundingClientRect();
    return box ? new DOMRect(view.left + box.left, view.top + box.top, box.width, box.height) : undefined;
  }, { title: titleOf(changes[index]), old: changes[index].old });
}
function markCurrent() { markChanges(); }
async function showChange(index, isAsked) {
  if (!changes[index]) return;
  const { sheet, row, col, old, from } = changes[index];
  const shown = changes;
  const target = workbook.sheetNames.indexOf(sheet);
  if (target < 0) return;
  if (target !== sheetView.sheetIndex) await sheetView.goToSheet(target);
  await sheetView.scrollToCell(viewer.columnName(col) + row, { align: "center" });
  if (shown !== changes || list.current !== index) return;
  markChanges();
  popup.hide();
  if (isAsked && (old !== undefined || from)) openPopup(index);
}

/** The texts of selected cells, a line for every row. */
function textOfAreas({ sheet, areas }) {
  const lines = [];
  let length = 0;
  for (const { top = 1, bottom = Infinity, left = 1, right = Infinity } of areas) {
    for (const [row, texts] of cells.get(sheet) ?? []) {
      // The rest would be cut anyway.
      if (row < top || row > bottom || length > 5000) continue;
      const last = Math.min(right, Math.max(...texts.keys()));
      const line = Array.from({ length: Math.max(0, last - left + 1) }, (_, index) =>
        viewer.shownText(texts.get(left + index) ?? "").replace(/\\s+/g, " ")).join("\\t");
      lines.push(line);
      length += line.length;
    }
  }
  return lines.join("\\n");
}
function targetOf() {
  if (!sheetView) return;
  const sheet = sheetName();
  const areas = (sheetView.selectionState?.areas ?? []).map((area) => ({
    top: area.top ?? area.firstRow,
    bottom: area.bottom ?? area.lastRow,
    left: area.left ?? area.firstColumn,
    right: area.right ?? area.lastColumn,
  }));
  const source = { sheet, areas };
  const address = areas.map((area) => viewer.cellsAddress(sheet, area)).join(", ") || viewer.cellsAddress(sheet, {});
  return { address: { cells: address }, ...viewer.cutQuote(textOfAreas(source)), source };
}
function placeOf({ cells }) { return cells; }
function markNoted() {}
function hasQuote({ source, quote }) { return viewer.cutQuote(textOfAreas(source)).quote === quote; }

let isWaiting = false;
function markSoon() {
  if (isWaiting) return;
  isWaiting = true;
  requestAnimationFrame(() => { isWaiting = false; markChanges(); });
}
function followReference(reference) {
  const [, name, cell] = /^#?(?:'?(.+?)'?!)?\\$?([A-Z]+\\$?\\d+)/i.exec(reference) ?? [];
  const index = name ? workbook.sheetNames.indexOf(name.replace(/''/g, "'")) : sheetView.sheetIndex;
  if (!cell || index < 0) return;
  sheetView.goToSheet(index).then(() => sheetView.scrollToCell(cell.replace("$", "")));
}
function createViewer(engine, holder, next) {
  return new Promise((resolve, reject) => {
    const created = engine.XlsxViewer.fromWorkbook(holder, next, {
      showZoomSlider: false,
      hiddenSheetMode: "skip",
      comments: true,
      zoomMin: 0.25,
      zoomMax: 4,
      // It can be called before the viewer is returned.
      onReady: () => setTimeout(() => resolve(created)),
      onError: (error) => { console.error(error); reject(error); },
      onHyperlinkClick: (target) => {
        if (target.kind === "internal") followReference(target.ref);
        else if (/^https?:/i.test(target.url)) post({ type: "link", url: target.url });
      },
      onSheetChange: () => { showNumber(); list.move(ticksOf()); markSoon(); },
      onViewportChange: markSoon,
      onScaleChange: () => requestAnimationFrame(showZoom),
    });
  });
}
async function showWorkbook(engine, next, isCurrent) {
  const holder = document.createElement("div");
  holder.className = "sheets";
  // Behind the old version until it is complete, so nothing flashes.
  container.prepend(holder);
  const created = await createViewer(engine, holder, next).catch((error) => {
    holder.remove();
    throw error;
  });
  if (sheetView) {
    const index = next.sheetNames.indexOf(workbook.sheetNames[sheetView.sheetIndex]);
    if (index >= 0) await created.goToSheet(index);
    created.setScale(sheetView.getScale());
    // This waits for the whole sheet. Until then there is nowhere to scroll to.
    await created.scrollToCell("A1");
    await created.setViewportOffset(sheetView.getViewportOffset());
  }
  if (!isCurrent()) {
    created.destroy();
    next.destroy();
    holder.remove();
    return;
  }
  sheetView?.destroy();
  workbook?.destroy();
  sheetView = created;
  workbook = next;
  overlay = document.createElement("div");
  overlay.className = "marks";
  // Moving the new sheet would reset its place.
  while (holder.nextSibling) holder.nextSibling.remove();
  container.append(overlay);
  sheets = next.sheetNames.map((_, index) => index).filter((index) => !next.isHidden(index));
  pages = sheets;
  $("total").textContent = "/ " + pages.length;
  showNumber();
  showZoom();
  searchAgain();
  post({ type: "shown" });
  compare();
}
// The frame may not write to the clipboard by itself. Without this, the viewer copies with the
// browser's own command, which works.
Object.defineProperty(navigator, "clipboard", { value: undefined });
onBytes(async (file) => {
  const turn = (latest += 1);
  try {
    const library = await engine;
    const { bytes, note } = await prepare(new Uint8Array(await file.arrayBuffer()));
    const next = await library.XlsxWorkbook.load(bytes.buffer, {
      chartEx: library.chartEx,
      threeD: library.threeD,
      tiff: library.tiff,
      ods: library.ods,
      xlsxWorksheetLimits: LIMITS,
    });
    if (turn !== latest) return next.destroy();
    await showWorkbook(library, next, () => turn === latest);
    if (turn === latest) post({ type: "result", failure: null, note });
  } catch (error) {
    if (turn === latest) await postFailure(error, file);
  }
});`;
