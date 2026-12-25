import type { PluginFilePanelProps } from "@getpaseo/plugin/client";
import viewer from "./vendor/viewer.json";

/** What the frame says, by the names of the messages. */
export const FRAME_LABELS = [
  "zoomIn",
  "zoomOut",
  "fitWidth",
  "page",
  "find",
  "previous",
  "next",
  "previousChange",
  "nextChange",
  "notCompared",
  "follow",
  "highlight",
  "deletedText",
  "textBefore",
  "movedFrom",
  "movedTo",
  "movedFromHere",
  "movedToHere",
  "movedRow",
  "deletedRows",
  "deletedColumn",
  "goThere",
  "addNote",
  "addNoteHint",
  "notePlaceholder",
  "add",
  "cancel",
  "onPage",
  "onPages",
  "onSlide",
  "onSlides",
] as const;
export type FrameLabels = Record<(typeof FRAME_LABELS)[number], string>;

/**
 * The page that shows a document of any format, with one toolbar for zoom, page numbers and
 * search. It runs in a sandbox without network access.
 *
 * `script` draws one format. It gets these functions:
 * - `post(message)` sends to the panel, `onMessage(listener)` receives from it.
 * - `setPages(nodes, elements)` puts the nodes into the view. The elements are the pages in them.
 * - `markChanges(index)` has to run after a page was drawn later than that.
 * - The window gets the event `zoomed` after `zoom` changed.
 * - `foundText(page, count)` tells that a page got more text, and how many matches it has now.
 * - `unread` is the number of pages that can still get text. Run `showCount()` after changing it.
 * It has to define these:
 * - `countMatches(query)` resolves to the number of matches on each page.
 * - `pageLines()` resolves to the lines or paragraphs of each page, see `Line` in
 *   viewer/compare.ts. Together, they are the letters of the page in the order of `readPage`.
 * - `drawn(index)` resolves when a page near the view shows its current text.
 * It can replace these functions:
 * - `selectedText()` returns the selected text as it should be copied.
 * - `isSlides()` tells whether the pages are slides.
 *
 * Comparing versions and going through the changes is the work of the scripts in viewer/.
 */
export function viewerHtml(input: {
  theme: PluginFilePanelProps["theme"];
  labels: FrameLabels;
  style?: string;
  script: string;
}): string {
  const { theme, labels, style = "", script } = input;
  const { colors } = theme;
  const attribute = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const button = (id: string, label: string, text: string) =>
    `<button id="${id}" title="${attribute(label)}" aria-label="${attribute(label)}">${text}</button>`;
  return `<style>
:root { --surface: ${colors.surface0}; --raised: ${colors.surface2}; --text: ${colors.foreground};
  --muted: ${colors.foregroundMuted}; --line: ${colors.border}; --accent: ${colors.accent};
  --on-accent: ${colors.accentForeground}; }
html, body { margin: 0; height: 100%; }
body { position: relative; display: flex; flex-direction: column; background: ${colors.surface1}; }
#bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 4px;
  padding: 4px 8px; white-space: nowrap;
  font: 12px system-ui, sans-serif; color: ${colors.foregroundMuted};
  background: ${colors.surface0}; border-bottom: 1px solid ${colors.border}; }
#bar button { min-width: 26px; height: 24px; padding: 0 6px; border: 0; border-radius: 5px;
  font: inherit; color: inherit; background: none; cursor: pointer; }
#bar button:hover { background: ${colors.surface2}; }
#bar input { width: 40px; height: 20px; padding: 0 4px; box-sizing: border-box; text-align: right;
  font: inherit; color: ${colors.foreground}; background: ${colors.surface1};
  border: 1px solid ${colors.border}; border-radius: 4px; }
#bar #query { flex: 0 1 160px; min-width: 80px; text-align: left; }
#bar .space { flex: 1; }
#bar [hidden] { display: none; }
#bar #follow[aria-pressed="true"] { color: ${colors.accentForeground}; background: ${colors.accent}; }
/* The button is a sample of the marks that it switches. */
#bar #highlight[aria-pressed="true"] { color: ${colors.foreground}; background: rgba(46, 204, 113, 0.3); }
/* Letters can reach into the box of the next one, so the colors have to be translucent. */
::highlight(changes) { background-color: rgba(46, 204, 113, 0.3); }
::highlight(moved) { background-color: rgba(77, 116, 240, 0.25); }
::highlight(noted) { background-color: rgba(255, 200, 0, 0.4); }
::highlight(current) { background-color: rgba(20, 30, 40, 0.16); }
::highlight(matches) { background-color: rgba(255, 200, 0, 0.4); }
::highlight(match) { background-color: rgba(255, 120, 0, 0.6); }
.mark { pointer-events: none; }
div.mark { position: absolute; }
.mark.changes { fill: rgba(46, 204, 113, 0.3); background: rgba(46, 204, 113, 0.3); }
.mark.moved { fill: rgba(77, 116, 240, 0.25); background: rgba(77, 116, 240, 0.25); }
.mark.deleted { background: rgba(224, 72, 62, 0.2); }
.mark.noted { fill: rgba(255, 200, 0, 0.4); background: rgba(255, 200, 0, 0.4); }
.mark.current { fill: rgba(20, 30, 40, 0.16); background: rgba(20, 30, 40, 0.16); }
.mark.matches { fill: rgba(255, 200, 0, 0.4); background: rgba(255, 200, 0, 0.4); }
.mark.match { fill: rgba(255, 120, 0, 0.6); background: rgba(255, 120, 0, 0.4); }
#scroll { flex: 1; min-height: 0; overflow: auto;
  scrollbar-color: ${colors.foregroundMuted} transparent; }
#pages { width: max-content; min-width: 100%; box-sizing: border-box; padding: 16px;
  display: flex; flex-direction: column; align-items: center; gap: 16px; }
${style}
</style>
<div id="bar">
  <input id="number" inputmode="numeric" aria-label="${attribute(labels.page)}"><span id="total"></span>
  <span id="changes"></span>
  <span id="notes"></span>
  <button id="follow" aria-pressed="false">${attribute(labels.follow)}</button>
  <button id="highlight" aria-pressed="true">${attribute(labels.highlight)}</button>
  <span class="space"></span>
  <span id="count"></span>
  <input id="query" type="search" placeholder="${attribute(labels.find)}" aria-label="${attribute(labels.find)}">
  ${button("previous", labels.previous, "↑")}${button("next", labels.next, "↓")}
  ${button("out", labels.zoomOut, "−")}<span id="percent"></span>${button("in", labels.zoomIn, "+")}
  ${button("fit", labels.fitWidth, "↔")}
</div>
<div id="scroll"><div id="pages"></div></div>
<script id="viewer">${viewer.script}</script>
<script>
const post = (message) => window.parent.postMessage(message, "*");
const onMessage = (listener) => addEventListener("message", (event) => {
  if (event.source === window.parent) listener(event.data);
});
const $ = (id) => document.getElementById(id);
const LABELS = ${JSON.stringify(labels).replace(/</g, "\\u003c")};
const scroller = $("scroll");
const container = $("pages");
let pages = [];
let widest = 0;
let zoom = 1;
let fitted = true;

function applyZoom(next) {
  const page = currentPage();
  const before = pages[page]?.getBoundingClientRect();
  const top = scroller.getBoundingClientRect().top;
  const part = before ? (top - before.top) / before.height : 0;
  zoom = Math.min(5, Math.max(0.2, next));
  container.style.zoom = zoom;
  $("percent").textContent = Math.round(zoom * 100) + "%";
  // Keep the place that was at the top.
  const after = pages[page]?.getBoundingClientRect();
  if (after) scroller.scrollTop += after.top - top + part * after.height;
  dispatchEvent(new Event("zoomed"));
}
function fit() {
  fitted = true;
  if (widest) applyZoom(Math.min(1.5, scroller.clientWidth / (widest + 32)));
}
function step(factor) {
  fitted = false;
  applyZoom(zoom * factor);
}
/** The page that covers the middle of the view. Pages are in order, so search by halves. */
function currentPage() {
  const middle = scroller.getBoundingClientRect().top + scroller.clientHeight / 2;
  let low = 0;
  let high = pages.length - 1;
  while (low < high) {
    const half = (low + high) >> 1;
    if (pages[half].getBoundingClientRect().bottom < middle) low = half + 1;
    else high = half;
  }
  return low;
}
function showNumber() {
  if (document.activeElement !== $("number")) $("number").value = pages.length ? currentPage() + 1 : "";
}
function goTo(index) {
  const page = pages[Math.min(pages.length - 1, Math.max(0, index))];
  if (page) scroller.scrollTop += page.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}
function setPages(nodes, elements) {
  // An update must not move the view.
  const { scrollTop, scrollLeft } = scroller;
  container.replaceChildren(...nodes);
  pages = elements;
  container.style.zoom = 1;
  widest = Math.max(0, ...pages.map((element) => element.offsetWidth));
  container.style.zoom = zoom;
  $("total").textContent = "/ " + pages.length;
  if (fitted) fit();
  scroller.scrollTop = scrollTop;
  scroller.scrollLeft = scrollLeft;
  showNumber();
  resetSearch();
  post({ type: "shown" });
  compare();
}
$("in").onclick = () => step(1.2);
$("out").onclick = () => step(1 / 1.2);
$("fit").onclick = fit;
$("number").onfocus = (event) => event.target.select();
$("number").onblur = showNumber;
$("number").onkeydown = (event) => {
  if (event.key !== "Enter") return;
  goTo(Number(event.target.value) - 1 || 0);
  event.target.blur();
};
scroller.addEventListener("scroll", showNumber, { passive: true });
// A pinch on a trackpad arrives as a wheel event with Control.
scroller.addEventListener("wheel", (event) => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  step(Math.exp(-event.deltaY / 200));
}, { passive: false });
addEventListener("keydown", (event) => {
  if (!event.metaKey && !event.ctrlKey) return;
  if (event.key === "=" || event.key === "+") step(1.2);
  else if (event.key === "-") step(1 / 1.2);
  else if (event.key === "0") fit();
  else if (event.key === "f") $("query").select();
  else return;
  event.preventDefault();
});

// Search ignores spaces and case: line breaks and justified text do not store their spaces alike.
const simplify = (text) => Array.from(text.replace(/\\s+/g, ""), (letter) => letter.toLowerCase()).join("");
let search = { query: "", counts: [], total: 0, current: -1 };
/** Shadows repeat the letters that they belong to. */
const isDecoration = (node) => node.parentElement.getAttribute("aria-hidden") === "true";
const squash = (text) => text.replace(/\\s+/g, "");
function readPage(page, change = simplify) {
  const letters = [];
  let text = "";
  const nodes = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) {
    if (isDecoration(nodes.currentNode)) continue;
    const node = nodes.currentNode;
    for (let offset = 0; offset < node.length; offset += 1) {
      const letter = change(node.data[offset]);
      text += letter;
      for (const _ of letter) letters.push([node, offset]);
    }
  }
  return { text, letters };
}
function rangeAt({ letters }, at, length) {
  const range = document.createRange();
  range.setStart(...letters[at]);
  const [node, offset] = letters[at + length - 1];
  range.setEnd(node, offset + 1);
  return range;
}
function rangesOn(content, query) {
  const ranges = [];
  for (let at = content.text.indexOf(query); at >= 0; at = content.text.indexOf(query, at + query.length)) {
    ranges.push(rangeAt(content, at, query.length));
  }
  return ranges;
}

/** The paragraphs and table cells of a page that is HTML. */
function linesIn(page) {
  const lines = [];
  let last;
  const nodes = document.createTreeWalker(page, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (nodes.nextNode()) {
    const node = nodes.currentNode;
    if (node instanceof Element) {
      if (node.localName === "br" && lines.length) lines[lines.length - 1].text += "\\n";
      continue;
    }
    if (isDecoration(node)) continue;
    const parent = node.parentElement;
    const block = parent.closest(".line") ?? parent.closest("div, p, td, text");
    if (block === last) lines[lines.length - 1].text += node.data;
    else lines.push({ text: node.data, isCell: Boolean(block?.closest("td")) });
    last = block;
  }
  return lines.filter(({ text }) => /\\S/.test(text));
}

const colors = Object.fromEntries(["changes", "moved", "current", "noted", "matches", "match"].map((name) => {
  const highlight = new Highlight();
  if (name.startsWith("m")) highlight.priority = name === "match" ? 2 : 1;
  CSS.highlights.set(name, highlight);
  return [name, highlight];
}));
/**
 * Colors a range and returns a function that removes the color. Text in a drawing has an element
 * for every letter and none for a space. Coloring its letters would leave gaps, so each line of it
 * gets a box below the letters instead.
 */
function color(name, range) {
  const parent = range.startContainer.parentElement;
  const layer = parent.closest(".text");
  const boxes = parent.closest("svg, foreignObject")?.matches("svg") ? boxesBelow(range, name)
    : layer ? boxesOver(range, name, layer)
    : null;
  if (boxes) return () => boxes.forEach((box) => box.remove());
  colors[name].add(range);
  return () => colors[name].delete(range);
}
const painted = {};
function paint(name, ranges) {
  painted[name]?.forEach((remove) => remove());
  painted[name] = ranges.map((range) => color(name, range));
}
function boxesBelow(range, name) {
  const lines = [];
  let last;
  const nodes = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  nodes.currentNode = range.startContainer;
  for (let node = range.startContainer; node; node = node === range.endContainer ? null : nodes.nextNode()) {
    const text = node.parentElement.closest("text");
    if (!text || text === last?.text) continue;
    const letter = { text, ...boxOf(text) };
    if (last && isNextTo(last, letter)) {
      const line = lines[lines.length - 1];
      for (const side of ["left", "top"]) line[side] = Math.min(line[side], letter[side]);
      for (const side of ["right", "bottom"]) line[side] = Math.max(line[side], letter[side]);
    } else lines.push({ ...letter });
    last = letter;
  }
  return lines.map(({ text, left, top, right, bottom }) => {
    const box = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    box.setAttribute("class", "mark " + name);
    box.setAttribute("x", left);
    box.setAttribute("y", top);
    box.setAttribute("width", right - left);
    box.setAttribute("height", bottom - top);
    text.before(box);
    return box;
  });
}
/** The same for text on a layer over its page, where every word can have another font. */
function boxesOver(range, name, layer) {
  const page = layer.getBoundingClientRect();
  const scale = page.width / layer.offsetWidth;
  const lines = [];
  for (const { left, top, right, bottom, width } of range.getClientRects()) {
    if (!width) continue;
    const line = lines[lines.length - 1];
    const height = bottom - top;
    const shared = line && Math.min(line.bottom, bottom) - Math.max(line.top, top);
    if (line && shared > Math.min(line.bottom - line.top, height) / 2
      && left >= line.left && left - line.right < height * 2) {
      line.top = Math.min(line.top, top);
      line.right = Math.max(line.right, right);
      line.bottom = Math.max(line.bottom, bottom);
    } else lines.push({ left, top, right, bottom });
  }
  return lines.map(({ left, top, right, bottom }) => {
    const box = document.createElement("div");
    box.className = "mark " + name;
    box.style.left = (left - page.left) / scale + "px";
    box.style.top = (top - page.top) / scale + "px";
    box.style.width = (right - left) / scale + "px";
    box.style.height = (bottom - top) / scale + "px";
    layer.parentNode.append(box);
    return box;
  });
}
/** The place of a letter among its neighbors, which can be turned or squeezed on its own. */
function boxOf(text) {
  const { x, y, width, height } = text.getBBox();
  let matrix = new DOMMatrix();
  for (let index = 0; index < text.transform.baseVal.length; index += 1) {
    const { a, b, c, d, e, f } = text.transform.baseVal.getItem(index).matrix;
    matrix = matrix.multiply(new DOMMatrix([a, b, c, d, e, f]));
  }
  const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]
    .map(([left, top]) => matrix.transformPoint({ x: left, y: top }));
  const across = corners.map((corner) => corner.x);
  const down = corners.map((corner) => corner.y);
  return { left: Math.min(...across), right: Math.max(...across), top: Math.min(...down), bottom: Math.max(...down) };
}
/** Whether two letters are on one line. The host has the same rules in linesOf. */
function isNextTo(one, next) {
  if (one.text.parentNode !== next.text.parentNode) return false;
  const height = Math.max(one.bottom - one.top, next.bottom - next.top);
  const width = Math.max(one.right - one.left, next.right - next.left);
  const sharedHeight = Math.min(one.bottom, next.bottom) - Math.max(one.top, next.top);
  const sharedWidth = Math.min(one.right, next.right) - Math.max(one.left, next.left);
  const isBeside = sharedHeight > Math.min(one.bottom - one.top, next.bottom - next.top) / 2
    && next.left >= one.left
    && (next.left - one.right < height * 2 || Boolean(next.text.closest('[clip-path*="cell-clip"]')));
  const isBelow = sharedWidth > width / 2 && next.top > one.top && next.top - one.bottom < height / 2;
  return isBeside || isBelow;
}
function reveal({ top, bottom, left, right }) {
  const view = scroller.getBoundingClientRect();
  if (top < view.top + 20 || bottom > view.bottom - 20) scroller.scrollTop += top - view.top - view.height / 3;
  if (left < view.left || right > view.right) scroller.scrollLeft += left - view.left - view.width / 3;
}

const popup = viewer.createPopup();
let compareVersion;
const list = viewer.createChangeList({ bar: $("changes"), scroller, labels: LABELS,
  heightOf: () => heightOfView(), show: (index) => showChange(index, true) });
let comparing = 0;
let changes = [];
let isCompared = false;
let following = false;
let highlighting = true;

/** Compares the version in view with the ones before it. */
async function compare() {
  const turn = (comparing += 1);
  // The places of the last changes are in the version before.
  changes = [];
  isCompared = false;
  popup.hide();
  paint("current", []);
  const version = await readVersion();
  if (turn !== comparing || !version) return;
  compareVersion ??= viewer.createComparer(versionKind(), $("viewer").textContent);
  const { changes: found, newest, isTooLarge } = await compareVersion(version);
  if (turn !== comparing) return;
  setChanges(found, version);
  isCompared = true;
  checkNotes();
  if (isTooLarge) return list.setTooLarge();
  const { current } = list;
  list.set(ticksOf());
  const isNew = newest >= 0;
  // Programs often write a file twice.
  list.select(!isNew ? Math.min(current, found.length - 1) : following ? newest : -1);
  markCurrent();
  if (isNew && following) void showChange(newest, false);
}

// What follows is about pages. Sheets have their own version of it.
function readVersion() { return pageLines(); }
function versionKind() { return "text"; }
function heightOfView() { return scroller.clientHeight; }
/** The letters of each page, as readPage finds them. */
let letters = [];
/** What there is to mark on each page. */
let changesOn = new Map();
let marksOn = new Map();
let oldMarks = new Map();
function setChanges(found, lines) {
  changes = found;
  letters = lines.map((page) => squash(page.map(({ text }) => text).join("")));
  changesOn = new Map();
  oldMarks = new Map();
  const add = (index, place, kind) => {
    const list = changesOn.get(place.page) ?? [];
    changesOn.set(place.page, list);
    list.push({ index, place, kind });
  };
  changes.forEach(({ kind, places, old, from }, index) => {
    if (kind !== "deleted") places.forEach((place) => add(index, place, kind === "moved" ? "moved" : "changes"));
    if (old !== undefined) add(index, places[0], "old");
    if (from) add(index, from, "from");
  });
  markChanges();
}
function ticksOf() {
  const all = container.getBoundingClientRect();
  const boxes = new Map();
  return changes.map(({ kind, places: [{ page, at }] }) => {
    if (!boxes.has(page)) boxes.set(page, pages[page].getBoundingClientRect());
    const { top, height } = boxes.get(page);
    return { kind, at: (top - all.top + height * at / Math.max(1, letters[page].length)) / all.height };
  });
}
/** Where a letter of the version is on its page, which can show more or other text than that. */
function findLetter(content, page, at) {
  const text = letters[page];
  if (content.text.startsWith(text)) return at;
  const nearest = (part, offset) => {
    if (!part) return;
    let best;
    for (let found = content.text.indexOf(part); found >= 0; found = content.text.indexOf(part, found + 1)) {
      if (best === undefined || Math.abs(found - at) < Math.abs(best - at)) best = found;
    }
    return best === undefined ? undefined : best + offset;
  };
  return nearest(text.slice(at, at + 24), 0) ?? nearest(text.slice(Math.max(0, at - 24), at), Math.min(24, at));
}
function rangeOf(content, { page, at, text }) {
  const from = findLetter(content, page, at);
  if (from !== undefined && content.text.startsWith(text, from)) return rangeAt(content, from, text.length);
  return rangesOn(content, text)[0];
}
/** Where text is missing: at the edge of the letter beside it. */
function gapOf(content, { page, at, text, isLineStart }) {
  const found = findLetter(content, page, at) ?? 0;
  if (!content.letters.length) return pages[page].getBoundingClientRect();
  const isBefore = Boolean(text) || isLineStart || !found;
  const { left, right, top, bottom, height } = rangeAt(content, Math.min(isBefore ? found : found - 1, content.letters.length - 1), 1).getBoundingClientRect();
  const x = isBefore ? left : right;
  // A line of its own was above this one.
  return isLineStart && !text ? new DOMRect(x, top - 2, 24, 3) : new DOMRect(x - (isBefore ? 3 : 0), top, 3, height);
}
/** Marks the current change again, as after its page was drawn anew. */
function markCurrent() {
  const place = changes[list.current]?.places[0];
  const isShown = highlighting && place?.text && pages[place.page]?.firstChild;
  paint("current", isShown ? [rangeOf(readPage(pages[place.page], squash), place)].filter(Boolean) : []);
}
/** Without an index, it does so on all pages. */
function markChanges(only) {
  const marked = [];
  for (const page of only === undefined ? new Set([...marksOn.keys(), ...changesOn.keys()]) : [only]) {
    marksOn.get(page)?.forEach((remove) => remove());
    marksOn.delete(page);
    if (!highlighting || !changes.length || !changesOn.has(page) || !pages[page]?.firstChild) continue;
    const content = readPage(pages[page], squash);
    const box = pages[page].getBoundingClientRect();
    const scale = box.width / pages[page].offsetWidth;
    // Reading places first and drawing afterwards keeps the browser from laying out the page again
    // for every mark.
    const parts = changesOn.get(page).map(({ index, place, kind }) => {
      if (kind === "changes" || kind === "moved") return { kind, range: rangeOf(content, place) };
      const { left, top, width, height } = gapOf(content, place);
      return { kind, index, style: { left: (left - box.left) / scale, top: (top - box.top) / scale,
        width: width / scale, height: height / scale } };
    });
    marked.push({ page, parts });
  }
  for (const { page, parts } of marked) {
    marksOn.set(page, parts.flatMap(({ kind, range, index, style }) => {
      if (!style) return range ? [color(kind, range)] : [];
      const mark = oldMark(index, kind);
      for (const [name, value] of Object.entries(style)) mark.style[name] = value + "px";
      pages[page].append(mark);
      return [() => mark.remove()];
    }));
  }
  markCurrent();
}
/** Says what was at the place of a change before, or for the old place of moved text, where it went. */
function titleOf({ kind, places: [place], from }, isOldPlace) {
  if (from?.page === place.page) return isOldPlace ? LABELS.movedToHere : LABELS.movedFromHere;
  if (isOldPlace) return LABELS.movedTo.replace("{{page}}", place.page + 1);
  // Pages can have other numbers now.
  if (from) return LABELS.movedFrom.replace("{{page}}", (from.oldPage === place.page ? from.page : from.oldPage) + 1);
  return kind === "deleted" ? LABELS.deletedText : LABELS.textBefore;
}
function oldMark(index, kind) {
  const isOldPlace = kind === "from";
  const mark = viewer.button("old-mark" + (isOldPlace ? " moved" : ""), titleOf(changes[index], isOldPlace), "",
    () => openPopup(index, mark, isOldPlace));
  if (!isOldPlace) oldMarks.set(index, mark);
  return mark;
}
function openPopup(index, anchor, isOldPlace) {
  if (!changes[index]) return;
  const { old, from } = changes[index];
  const rectOf = () => anchor.isConnected === false ? undefined : anchor.getBoundingClientRect();
  popup.show(rectOf, { title: titleOf(changes[index], isOldPlace), old, action: from && { label: LABELS.goThere, run: () => {
    list.select(index);
    void (isOldPlace ? showChange(index, true) : showPlace(from));
  } } });
}
/** Resolves to the text of a page near the view. */
async function showPage(page) {
  if (Math.abs(currentPage() - page) > 1) goTo(page);
  const shown = changes;
  await drawn(page);
  return shown === changes ? readPage(pages[page], squash) : null;
}
async function showPlace(place) {
  const content = await showPage(place.page);
  if (content) reveal(gapOf(content, place));
}
async function showChange(index, isAsked) {
  // A newer version is being compared.
  if (!changes[index]) return;
  const { places: [place], old, from } = changes[index];
  const content = await showPage(place.page);
  if (!content || list.current !== index) return;
  const range = place.text ? rangeOf(content, place) : undefined;
  paint("current", range ? [range] : []);
  reveal(range?.getBoundingClientRect() ?? gapOf(content, place));
  const mark = oldMarks.get(index);
  const anchor = mark?.isConnected ? mark : range;
  popup.hide();
  if (isAsked && anchor && (old !== undefined || from)) openPopup(index, anchor);
}
$("follow").onclick = () => {
  following = !following;
  $("follow").setAttribute("aria-pressed", following);
  if (following && list.current < 0) list.step(1);
};

function setHighlighting(value) {
  highlighting = value;
  $("highlight").setAttribute("aria-pressed", value);
  markChanges();
}
$("highlight").onclick = () => {
  setHighlighting(!highlighting);
  post({ type: "highlight", value: highlighting });
};
onMessage((message) => { if (message.type === "highlight") setHighlighting(message.value); });

// Notes for the agent. The panel collects them and tells about those that it has.
function isSlides() { return false; }
function selectedText() { return getSelection().toString(); }
function targetOf() {
  const selection = getSelection();
  const range = selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
  const pageOf = (node) => pages.findIndex((page) => page.contains(node));
  const first = range ? pageOf(range.startContainer) : -1;
  if (first < 0) return pages.length ? { address: { pages: [currentPage() + 1, currentPage() + 1] }, quote: "" } : undefined;
  const last = Math.max(first, pageOf(range.endContainer));
  const quote = viewer.cutQuote(selectedText());
  return { address: { pages: [first + 1, last + 1], heading: headingAbove(range) }, ...quote,
    isUncertain: [...pages[first].querySelectorAll(".word")].some((word) => range.intersectsNode(word)) || undefined };
}
function markNoted(isWriting) {
  const selection = getSelection();
  const isOnPage = isWriting && !selection.isCollapsed && container.contains(selection.anchorNode);
  paint("noted", isOnPage ? [selection.getRangeAt(0).cloneRange()] : []);
}
/** Only DOCX files tell in the page what is a heading. */
function headingAbove(range) {
  let found;
  for (const line of container.querySelectorAll('p[class*="heading" i], p[class*="title" i]')) {
    if (range.comparePoint(line, 0) >= 0) break;
    if (line.textContent.trim()) found = line;
  }
  return found?.textContent.trim().slice(0, 100);
}
function placeOf({ pages: [first, last] }) {
  const label = isSlides() ? (first === last ? LABELS.onSlide : LABELS.onSlides) : first === last ? LABELS.onPage : LABELS.onPages;
  return label.replace("{{page}}", first).replace("{{first}}", first).replace("{{last}}", last);
}
viewer.createNotes({ bar: $("notes"), holder: document.body, labels: LABELS,
  targetOf: () => targetOf(), placeOf: (address) => placeOf(address),
  mark: (isWriting) => markNoted(isWriting),
  add: (note) => post({ type: "note", note: { ...note, place: placeOf(note.address) } }) });
let collected = [];
function hasQuote({ quote, isCut }) {
  return letters.join("").includes(squash(isCut ? quote.slice(0, -1) : quote));
}
/** Tells which notes are about text that the document does not have any more. */
function checkNotes() {
  if (collected.length) post({ type: "missing", ids: collected.filter((note) => note.quote && !note.isUncertain && !hasQuote(note)).map(({ id }) => id) });
}
onMessage((message) => {
  if (message.type !== "notes") return;
  collected = message.notes;
  if (isCompared) checkNotes();
});

function clearMatches() {
  paint("matches", []);
  paint("match", []);
}
function resetSearch() {
  search = { query: "", counts: [], total: 0, current: -1 };
  clearMatches();
  $("count").textContent = "";
}
let unread = 0;
function showCount() {
  if (!search.query) return;
  const place = search.total ? search.current + 1 + " / " + search.total : unread ? "" : "0";
  $("count").textContent = place + (unread ? " …" : "");
}
const matchesBefore = (page) => search.counts.slice(0, page).reduce((sum, count) => sum + count, 0);
function foundText(page, count) {
  const added = count - search.counts[page];
  // A search that has no counts yet will find the text itself.
  if (!added) return;
  const isFirst = !search.total;
  const current = search.counts.findIndex((_, index) => matchesBefore(index + 1) > search.current);
  search.counts[page] = count;
  search.total += added;
  if (isFirst) {
    search.current = -1;
    // Whoever scrolled on meanwhile wants to stay there.
    if (scroller.scrollTop === search.top) find(1);
    return showCount();
  }
  if (page < current) search.current += added;
  search.current = Math.min(search.current, search.total - 1);
  if (page === current) paint("matches", rangesOn(readPage(pages[page]), search.query));
  showCount();
}
async function find(direction) {
  const query = simplify($("query").value);
  if (!query) return resetSearch();
  if (query !== search.query) {
    const started = { query, counts: [], total: 0, current: -1 };
    search = started;
    $("count").textContent = "…";
    const counts = await countMatches(query);
    if (search !== started) return;
    search.counts = counts;
    search.total = matchesBefore(counts.length);
    search.top = scroller.scrollTop;
    // Start with the page in view.
    search.current = matchesBefore(currentPage()) - (direction > 0 ? 1 : 0);
  }
  if (!search.total) { showCount(); return clearMatches(); }
  search.current = (search.current + direction + search.total) % search.total;
  showCount();
  let index = search.current;
  let page = 0;
  while (index >= search.counts[page]) index -= search.counts[page++];
  const active = search;
  const position = search.current;
  if (Math.abs(currentPage() - page) > 1) goTo(page);
  await drawn(page);
  if (search !== active || search.current !== position) return;
  const ranges = rangesOn(readPage(pages[page]), query);
  const range = ranges[index];
  paint("matches", ranges);
  if (!range) return;
  paint("match", [range]);
  reveal(range.getBoundingClientRect());
}
$("next").onclick = () => find(1);
$("previous").onclick = () => find(-1);
$("query").oninput = () => { if (!$("query").value) resetSearch(); };
$("query").onkeydown = (event) => {
  if (event.isComposing) return;
  if (event.key === "Enter") find(event.shiftKey ? -1 : 1);
  else if (event.key === "Escape") { event.target.value = ""; resetSearch(); event.target.blur(); }
};
new ResizeObserver(() => { if (fitted) fit(); }).observe(scroller);
// The frame must not navigate. Follow links inside the document and hand others to the panel.
addEventListener("click", (event) => {
  const link = event.composedPath().find((node) => node instanceof Element && node.closest("a"))?.closest("a");
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute("href") ?? link.getAttribute("xlink:href") ?? "";
  if (href.startsWith("#")) document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
  else if (/^https?:/i.test(href)) post({ type: "link", url: href });
}, true);
${script}
post({ type: "ready" });
</script>`;
}
