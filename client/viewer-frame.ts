import type { PluginFilePanelProps } from "@getpaseo/plugin/client";

export interface FrameLabels {
  zoomIn: string;
  zoomOut: string;
  fitWidth: string;
  page: string;
  find: string;
  previous: string;
  next: string;
  changes: string;
  follow: string;
  highlight: string;
}

/**
 * The page that shows a document of any format, with one toolbar for zoom, page numbers and
 * search. It runs in a sandbox without network access.
 *
 * `script` draws one format. It gets these functions:
 * - `post(message)` sends to the panel, `onMessage(listener)` receives from it.
 * - `setPages(nodes, elements)` puts the nodes into the view. The elements are the pages in them.
 * - `markChanges()` has to run after a page was drawn later than that.
 * It has to define these:
 * - `countMatches(query)` resolves to the number of matches on each page.
 * - `pageLines()` resolves to the simplified lines or paragraphs of each page.
 * - `drawn(index)` resolves when a page near the view shows its current text.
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
html, body { margin: 0; height: 100%; }
body { display: flex; flex-direction: column; background: ${colors.surface1}; }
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
#bar #changes { color: ${colors.statusSuccess}; }
#bar #follow[aria-pressed="true"] { color: ${colors.accentForeground}; background: ${colors.accent}; }
/* The button is a sample of the marks that it switches. */
#bar #highlight[aria-pressed="true"] { color: ${colors.foreground}; background: rgba(46, 204, 113, 0.3); }
/* Letters can reach into the box of the next one, so the colors have to be translucent. */
::highlight(changes) { background-color: rgba(46, 204, 113, 0.3); }
::highlight(matches) { background-color: rgba(255, 200, 0, 0.4); }
::highlight(match) { background-color: rgba(255, 120, 0, 0.6); }
#scroll { flex: 1; min-height: 0; overflow: auto;
  scrollbar-color: ${colors.foregroundMuted} transparent; }
#pages { width: max-content; min-width: 100%; box-sizing: border-box; padding: 16px;
  display: flex; flex-direction: column; align-items: center; gap: 16px; }
${style}
</style>
<div id="bar">
  <input id="number" inputmode="numeric" aria-label="${attribute(labels.page)}"><span id="total"></span>
  <button id="changes" title="${attribute(labels.changes)}" aria-label="${attribute(labels.changes)}" hidden></button>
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
<script>
const post = (message) => window.parent.postMessage(message, "*");
const onMessage = (listener) => addEventListener("message", (event) => {
  if (event.source === window.parent) listener(event.data);
});
const $ = (id) => document.getElementById(id);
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
function readPage(page) {
  const letters = [];
  let text = "";
  const nodes = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) {
    const node = nodes.currentNode;
    for (let offset = 0; offset < node.length; offset += 1) {
      const letter = simplify(node.data[offset]);
      text += letter;
      for (const _ of letter) letters.push([node, offset]);
    }
  }
  return { text, letters };
}
function rangesOn({ text, letters }, query) {
  const ranges = [];
  for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, at + query.length)) {
    const range = document.createRange();
    range.setStart(...letters[at]);
    const [node, offset] = letters[at + query.length - 1];
    range.setEnd(node, offset + 1);
    ranges.push(range);
  }
  return ranges;
}
function reveal(range) {
  const box = range.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  if (box.top < view.top + 20 || box.bottom > view.bottom - 20) scroller.scrollTop += box.top - view.top - view.height / 3;
  if (box.left < view.left || box.right > view.right) scroller.scrollLeft += box.left - view.left - view.width / 3;
}

// Marks the lines that the last change of the file added or rewrote.
let lastLines = null;
let comparing = 0;
let changes = [];
let change = -1;
let following = false;
let highlighting = true;
async function compare() {
  const turn = (comparing += 1);
  const lines = await pageLines();
  if (turn !== comparing) return;
  if (lastLines) {
    const known = new Map();
    for (const line of lastLines.flat()) known.set(line, (known.get(line) ?? 0) + 1);
    const found = [];
    lines.forEach((texts, page) => texts.forEach((line) => {
      const count = known.get(line) ?? 0;
      if (count) known.set(line, count - 1);
      // Numbers alone are mostly page numbers that moved.
      else if (/\\p{L}/u.test(line)) found.push({ page, line });
    }));
    // Programs often write a file twice. The second time must not remove the marks.
    if (found.length) {
      changes = found;
      change = -1;
      $("changes").textContent = "● " + changes.length;
      $("changes").hidden = false;
      if (following) goToChange();
    }
  }
  lastLines = lines;
  markChanges();
}
/** Finds the text of a change. Its words can also be a part of other lines on the page. */
function rangeOf(index, content) {
  const { page, line } = changes[index];
  const ranges = rangesOn(content, line);
  const whole = ranges.filter(({ startContainer }) => {
    const paragraph = startContainer.parentElement.closest("p");
    return paragraph && simplify(paragraph.textContent) === line;
  });
  const found = whole.length ? whole : ranges;
  const before = changes.slice(0, index).filter((other) => other.page === page && other.line === line);
  return found[Math.min(before.length, found.length - 1)];
}
function markChanges() {
  if (!highlighting) return CSS.highlights.delete("changes");
  const ranges = [];
  const read = new Map();
  for (const [index, { page }] of changes.entries()) {
    if (!pages[page]?.firstChild) continue;
    if (!read.has(page)) read.set(page, readPage(pages[page]));
    const range = rangeOf(index, read.get(page));
    if (range) ranges.push(range);
  }
  CSS.highlights.set("changes", new Highlight(...ranges));
}
async function goToChange() {
  if (!changes.length) return;
  change = (change + 1) % changes.length;
  const index = change;
  const { page } = changes[index];
  if (Math.abs(currentPage() - page) > 1) goTo(page);
  const shown = changes;
  await drawn(page);
  if (shown !== changes) return;
  const range = pages[page] && rangeOf(index, readPage(pages[page]));
  if (range) reveal(range);
  else goTo(page);
}
$("changes").onclick = goToChange;
$("follow").onclick = () => {
  following = !following;
  $("follow").setAttribute("aria-pressed", following);
  if (following) goToChange();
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

function clearMatches() {
  CSS.highlights.delete("matches");
  CSS.highlights.delete("match");
}
function resetSearch() {
  search = { query: "", counts: [], total: 0, current: -1 };
  clearMatches();
  $("count").textContent = "";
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
    search.total = counts.reduce((sum, count) => sum + count, 0);
    // Start with the page in view.
    const before = counts.slice(0, currentPage()).reduce((sum, count) => sum + count, 0);
    search.current = before - (direction > 0 ? 1 : 0);
  }
  if (!search.total) { $("count").textContent = "0"; return clearMatches(); }
  search.current = (search.current + direction + search.total) % search.total;
  $("count").textContent = search.current + 1 + " / " + search.total;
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
  CSS.highlights.set("matches", new Highlight(...ranges));
  if (!range) return;
  const current = new Highlight(range);
  current.priority = 1;
  CSS.highlights.set("match", current);
  reveal(range);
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
