/**
 * Reads PDF pages without usable text on the host, see server/recognition.ts. It adds the words to
 * the page like other text, so selecting, copying and searching work the same.
 *
 * - `startReading(source, tools)` runs once the document is shown. `tools` has
 *   - `needsText(index)`, which resolves to false, "add" or "check". The last one is for text that
 *     looks wrong. It is replaced if the picture of the page says something else.
 *   - `addText(layer, runs)`, see page-frame.ts.
 * - `recognized[index]` holds `{ runs, isInstead }` of the pages read so far.
 */
export const RECOGNITION_SCRIPT = `
// Reading takes up to a second per page and keeps the host busy, so long documents wait for a search.
const MAX_UNASKED = 40;
// The host reads two pages at a time.
const LANES = 2;
let recognized = [];
let reading = null;
const answers = new Map();
let lastRequest = 0;

const recognizePage = (page) => new Promise((resolve) => {
  lastRequest += 1;
  answers.set(lastRequest, resolve);
  post({ type: "recognize", request: lastRequest, page });
});
onMessage((message) => {
  if (message.type === "recognized") {
    answers.get(message.request)?.(message);
    answers.delete(message.request);
  } else if (message.type === "reading" && reading) {
    reading.isStopped = !message.value;
    if (message.value) {
      reading.isAsked = true;
      reading.failure = undefined;
    }
    readOn();
  }
});

async function startReading(source, tools) {
  const started = { source, tools, left: new Map(), total: 0, done: 0, busy: 0, unasked: 0,
    isAsked: false, isStopped: false, failure: undefined };
  reading = started;
  recognized = [];
  readOn();
  for (let index = 0; index < source.pages.length; index += 1) {
    const need = await tools.needsText(index);
    if (reading !== started) return;
    if (!need) continue;
    started.left.set(index, need);
    started.total += 1;
    readOn();
  }
}
/** A search needs the text of all pages. */
function readAll() {
  if (!reading) return;
  reading.isAsked = true;
  readOn();
}
function readOn() {
  const { left, isStopped, isAsked, failure } = reading;
  while (left.size && !isStopped && !failure && reading.busy < LANES
    && (isAsked || reading.unasked < MAX_UNASKED || near.has(nextToRead()))) {
    void readPicture(reading, nextToRead());
  }
  const isReading = reading.busy > 0;
  unread = isReading ? left.size + reading.busy : 0;
  showCount();
  post({ type: "reading", total: reading.total, done: reading.done, isReading: isReading && !isStopped, failure });
}
/** Pages near the one in view go first. */
function nextToRead() {
  const middle = currentPage();
  return [...reading.left.keys()].reduce((best, index) =>
    Math.abs(index - middle) < Math.abs(best - middle) ? index : best);
}
/** Runs when other pages come near the view. */
function readNear() {
  if (reading?.left.size && !reading.busy) readOn();
}

async function readPicture(started, index) {
  const need = started.left.get(index);
  started.left.delete(index);
  started.busy += 1;
  started.unasked += 1;
  const { words, failure } = await recognizePage(index);
  if (reading !== started) return;
  started.busy -= 1;
  if (failure) {
    // The host may be able to read it later.
    started.left.set(index, need);
    started.failure = failure;
    return readOn();
  }
  const { width, height } = started.source.pages[index];
  const known = await runsOf(index);
  if (reading !== started) return;
  const runs = words.map(([text, x1, y1, x2, y2, x3, y3]) => ({
    text,
    x: x1 * width,
    y: y1 * height,
    w: Math.hypot((x2 - x1) * width, (y2 - y1) * height),
    h: Math.hypot((x3 - x1) * width, (y3 - y1) * height),
    angle: Math.atan2((y2 - y1) * height, (x2 - x1) * width),
  }));
  const isInstead = need === "check" && isWrong(known, runs);
  const news = need === "check" ? (isInstead ? runs : []) : runs.filter((run) => !isCovered(run, known));
  // An empty page, or one whose own text was right after all.
  if (!news.length) started.total -= 1;
  else {
    started.done += 1;
    recognized[index] = { runs: news, isInstead };
    const layer = pages[index]?.querySelector(".text");
    if (layer) addRecognized(layer, index, started.tools.addText);
    foundText(index, countOn(search.query, index, linesOf(known)));
  }
  readOn();
}
/** Whether a page's own text, such as the stamp of a scanner app, already has this word. */
function isCovered({ x, y, w, h, angle }, known) {
  const across = x + (Math.cos(angle) * w - Math.sin(angle) * h) / 2;
  const down = y + (Math.sin(angle) * w + Math.cos(angle) * h) / 2;
  return known.some((run) =>
    across > run.x && across < run.x + run.w && down > run.y && down < run.y + run.h);
}
/** Compares pairs of letters, because wrong texts often use the right letters in other places. */
function isWrong(known, runs) {
  const pairsOf = (list) => {
    const text = simplify(list.map(({ text }) => text).join(""));
    return new Set(Array.from({ length: Math.max(0, text.length - 1) }, (_, at) => text.slice(at, at + 2)));
  };
  const seen = pairsOf(runs);
  const stored = pairsOf(known);
  return seen.size >= 10 && [...seen].filter((pair) => stored.has(pair)).length < seen.size * 0.4;
}
/** Adds the words of a page to its layer. Links stay on top of them. */
function addRecognized(layer, index, addText) {
  const { runs, isInstead } = recognized[index];
  if (isInstead) layer.querySelectorAll("span").forEach((span) => span.remove());
  const words = document.createDocumentFragment();
  addText(words, runs);
  // The gap between two of them is a space, see the copying in page-frame.ts.
  for (const word of words.children) word.className = "word";
  layer.insertBefore(words, layer.querySelector("a"));
}
/** The text of a page like \`readPage\` finds it: its own, followed by the recognized words. */
function textOn(index, lines) {
  const { runs = [], isInstead } = recognized[index] ?? {};
  return simplify((isInstead ? "" : lines.map(({ text }) => text).join("")) + runs.map(({ text }) => text).join(""));
}
const countOn = (query, index, lines) => query ? textOn(index, lines).split(query).length - 1 : 0;`;
