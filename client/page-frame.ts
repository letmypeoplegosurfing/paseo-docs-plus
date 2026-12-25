import { RECOGNITION_SCRIPT } from "./recognition-frame";
import { STATIC_DRAWING } from "./static-drawing";

/** Pages that an engine draws as pictures, with invisible text on top to select and search. */
export const PAGE_STYLE = `
.page { position: relative; overflow: hidden; contain: paint; background: #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3); }
.page svg { display: block; }
.page canvas { position: absolute; inset: 0; width: 100% !important; height: 100% !important; }
.page .text { position: absolute; inset: 0; }`;

/**
 * It needs `prepare(bytes)`, see engine-frame.ts, and `openDocument(engine, prepared)`, which
 * resolves to an object with
 * - `pages`: their sizes in px.
 * - `draw(canvas, index, scale)`: draws a page. `scale` is the number of dots per px.
 * - `runs(index)`: resolves to the pieces of text of a page, in reading order, with their place.
 * - `addText(layer, runs, index)`: puts them on the page, where each one is a line or a part of it.
 * - `close()`
 *
 * It can also have
 * - `opened()`: runs once the document is shown.
 * - `moved()`: runs when other pages come near the view.
 * - `beforeSearch()`
 * - `count(query, index, lines)`: the matches on a page that has more text than its runs.
 *
 * Instead of `draw`, `runs` and `addText`, it can have `element(index)`, which returns the content of a page.
 * Such a page can have no height, and is as high as its content then.
 *
 * Only pages near the view are drawn, so documents with hundreds of pages stay fast.
 */
export const PAGE_SCRIPT = `
// Phones refuse to draw larger pictures.
const MAX_DOTS = 16_000_000;
let shown = null;
let latest = 0;
let texts = [];
let near = new Set();
let isDrawing = false;
let waiting = [];

const runsOf = (index) => (texts[index] ??= shown.runs(index).catch(() => []));
function linesOf(runs) {
  const lines = [];
  let last;
  for (const run of runs) {
    const gap = last && run.x - last.x - last.w;
    const isNext = last && Math.abs(run.y - last.y) < run.h / 2 && run.x >= last.x && gap < run.h * 2;
    if (isNext) lines[lines.length - 1] += (gap > run.h / 5 ? " " : "") + run.text;
    else lines.push(run.text);
    last = run;
  }
  return lines.filter((line) => /\\S/.test(line)).map((text) => ({ text }));
}
async function pageLines() {
  const started = shown;
  const lines = [];
  for (let index = 0; index < pages.length; index += 1) {
    // Pages in view go first.
    while (isDrawing) await new Promise((resolve) => setTimeout(resolve, 30));
    if (shown !== started) return [];
    lines.push(shown.element ? linesIn(shown.element(index)) : linesOf(await runsOf(index)));
    if (index % 10 === 9) await new Promise((resolve) => setTimeout(resolve));
  }
  return lines;
}
const countIn = (query, index, lines) => shown.count
  ? shown.count(query, index, lines)
  : simplify(lines.map(({ text }) => text).join("")).split(query).length - 1;
async function countMatches(query) {
  shown.beforeSearch?.();
  return (await pageLines()).map((lines, index) => countIn(query, index, lines));
}

function scaleOf(index) {
  if (shown.element) return 1;
  const { width, height } = shown.pages[index];
  return Math.min((devicePixelRatio || 1) * zoom, Math.sqrt(MAX_DOTS / (width * height)));
}
const isDrawn = (index) => pages[index]?.picture?.of === shown && pages[index].picture.scale === scaleOf(index);
const drawn = (index) => isDrawn(index)
  ? Promise.resolve()
  : new Promise((resolve) => waiting.push({ index, resolve }));

async function drawPage(index) {
  const page = pages[index];
  const source = shown;
  const scale = scaleOf(index);
  const picture = { of: source, scale };
  if (source.element) {
    page.replaceChildren(source.element(index));
    page.picture = picture;
    return markChanges(index);
  }
  const { width, height } = source.pages[index];
  const canvas = document.createElement("canvas");
  try {
    await source.draw(canvas, index, scale);
    const hasText = page.picture?.of === source;
    const layer = document.createElement("div");
    if (!hasText) {
      layer.className = "text";
      source.addText(layer, await runsOf(index), index);
    }
    if (source !== shown || !near.has(index)) return;
    // The old picture stays until the new one is complete, so nothing flashes.
    if (hasText) page.querySelector("canvas").replaceWith(canvas);
    else page.replaceChildren(canvas, layer);
    if (!hasText) markChanges(index);
  } catch (error) {
    if (source !== shown) return;
    console.error(error);
  }
  page.picture = picture;
}
async function drawNear() {
  if (isDrawing) return;
  isDrawing = true;
  for (;;) {
    waiting = waiting.filter(({ index, resolve }) => isDrawn(index) && index in pages ? resolve() : true);
    const middle = currentPage();
    const [next] = [...near].filter((index) => index in pages && !isDrawn(index))
      .sort((one, other) => Math.abs(one - middle) - Math.abs(other - middle));
    if (next === undefined) break;
    await drawPage(next);
  }
  isDrawing = false;
}
const observer = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const index = pages.indexOf(target);
    if (isIntersecting) near.add(index);
    else if (shown.pages[index]?.height) {
      near.delete(index);
      target.replaceChildren();
      target.picture = null;
    }
  }
  drawNear();
  shown.moved?.();
}, { root: scroller, rootMargin: "1200px 0px" });

let redraw;
addEventListener("zoomed", () => {
  clearTimeout(redraw);
  redraw = setTimeout(drawNear, 150);
});
function showDocument(source) {
  const before = shown;
  shown = source;
  texts = [];
  near = new Set();
  waiting = [];
  observer.disconnect();
  const elements = source.pages.map(({ width, height }, index) => {
    const element = pages[index] ?? document.createElement("div");
    element.className = "page";
    element.style.width = width + "px";
    element.style.height = height ? height + "px" : "";
    element.id = "page-" + index;
    // Its height has to be known before the view returns to its place.
    if (!height) {
      element.replaceChildren(source.element(index));
      element.picture = { of: source, scale: 1 };
    }
    return element;
  });
  setPages(elements, elements);
  pages.forEach((element) => observer.observe(element));
  before?.close();
}
onBytes(async (file) => {
  const turn = (latest += 1);
  try {
    const prepared = await prepare(new Uint8Array(await file.arrayBuffer()));
    const source = await openDocument(await engine, prepared);
    if (turn !== latest) return source.close();
    showDocument(source);
    source.opened?.();
    post({ type: "result", failure: null, note: prepared.note });
  } catch (error) {
    if (turn === latest) await postFailure(error, file);
  }
});
// The browser itself copies HTML well.
const isHtml = () => shown?.element && !container.querySelector(".page .line");
/** The pieces of text have their own places, so the lines have to come from those. */
function selectedText() {
  const selection = getSelection();
  if (isHtml()) return selection.toString();
  const range = selection.getRangeAt(0);
  let copied = "";
  let last;
  for (const node of container.querySelectorAll(".page .text")) {
    if (!range.intersectsNode(node)) continue;
    const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode;
      if (!range.intersectsNode(text) || isDecoration(text)) continue;
      const from = text === range.startContainer ? range.startOffset : 0;
      const to = text === range.endContainer ? range.endOffset : text.length;
      const box = text.parentElement.getBoundingClientRect();
      if (last) {
        const shared = Math.min(box.bottom, last.bottom) - Math.max(box.top, last.top);
        const gap = box.left - last.right;
        if (shared < Math.min(box.height, last.height) / 2 || box.left < last.left) copied += "\\n";
        else if (gap > box.height * 2) copied += "\\t";
        else if ((gap > box.height / 5 || text.parentElement.className === "word") && !/\\s$/.test(copied)) copied += " ";
      }
      copied += text.data.slice(from, to);
      last = box;
    }
  }
  return copied;
}
addEventListener("copy", (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
    || !getSelection().rangeCount || isHtml()) return;
  event.clipboardData.setData("text/plain", selectedText());
  event.preventDefault();
});
function followLink(target, goToTarget) {
  if (target.kind === "external") {
    if (/^https?:/i.test(target.url)) post({ type: "link", url: target.url });
  } else {
    const index = goToTarget(target);
    if (index >= 0) goTo(index);
  }
}`;

const OPTIONS = `{ chartEx: engine.chartEx, threeD: engine.threeD, tiff: engine.tiff }`;

export const WORD_SCRIPT = `
async function openDocument(engine, { bytes }) {
  const document = await engine.DocxDocument.load(bytes.buffer, { ...${OPTIONS}, odt: engine.odt });
  const pages = Array.from({ length: document.pageCount }, (_, index) => {
    const { widthPt, heightPt } = document.pageSize(index);
    return { width: Math.round(widthPt / 0.75), height: Math.round(heightPt / 0.75) };
  });
  return {
    pages,
    draw: (canvas, index, dpr) =>
      document.renderPage(canvas, index, { width: pages[index].width, dpr }),
    runs: (index) => document.collectPageRuns(index, { width: pages[index].width }),
    addText: (layer, runs, index) => {
      const { width, height } = pages[index];
      engine.buildDocxTextLayer(layer, runs, width, height, (target) =>
        followLink(target, ({ ref }) => document.getBookmarkPage(ref)), undefined, index);
    },
    close: () => document.destroy(),
  };
}`;

export const IS_SLIDES = `
function isSlides() { return true; }`;

export const SLIDES_SCRIPT = `${IS_SLIDES}
async function openDocument(engine, { bytes }) {
  const document = await engine.PptxPresentation.load(bytes.buffer, { ...${OPTIONS}, odp: engine.odp });
  // The file measures in EMU, 9525 to a px.
  const width = Math.round(document.slideWidth / 9525);
  const height = Math.round(document.slideHeight / 9525);
  return {
    pages: Array.from({ length: document.slideCount }, () => ({ width, height })),
    draw: (canvas, index, dpr) => document.renderSlide(canvas, index, {
      width,
      dpr,
      skipMediaControls: true,
      dim: document.isHidden(index) ? { color: "#ffffff", opacity: 0.6 } : undefined,
    }),
    runs: async (index) => (await document.collectSlideRuns(index, width)).map((run) =>
      ({ ...run, x: run.shapeX + run.inShapeX, y: run.shapeY + run.inShapeY })),
    addText: (layer, runs, index) =>
      engine.buildPptxTextLayer(layer, runs, width, height, (target) =>
        followLink(target, ({ ref, slideIndex }) =>
          slideIndex ?? document.resolveInternalTarget(ref, index)), index),
    close: () => document.destroy(),
  };
}`;

/** Text by its place on the page, for engines that do not add it themselves. */
const ADD_TEXT = `
const measure = document.createElement("canvas").getContext("2d");
function addText(layer, runs) {
  for (const { text, x, y, w, h, angle = 0 } of runs) {
    const span = document.createElement("span");
    span.textContent = text;
    measure.font = h + "px sans-serif";
    const width = measure.measureText(text).width;
    span.style.cssText = "position:absolute;white-space:pre;color:transparent;transform-origin:0 0;"
      + "line-height:1;font:" + h + "px/1 sans-serif;left:" + x + "px;top:" + y + "px;"
      + "transform:rotate(" + angle + "rad) scaleX(" + (width ? w / width : 1) + ")";
    layer.append(span);
  }
}`;

export const PDF_SCRIPT = `${ADD_TEXT}
${RECOGNITION_SCRIPT}
/** Letters that a text has only if the file does not say what its signs mean. */
const NOT_LETTERS = /[\\p{Cc}\\p{Co}\\p{Cn}\\uFFFD]/gu;
function looksWrong(text) {
  const counts = new Map();
  for (const [sign] of text.matchAll(NOT_LETTERS)) counts.set(sign, (counts.get(sign) ?? 0) + 1);
  // Some programs store one of them for every space.
  const others = [...counts.values()].sort((one, other) => other - one).slice(1);
  const scripts = new Set(text.match(/[\\u0530-\\u10ff\\u1200-\\u1dff]/g)?.map((letter) => letter.charCodeAt(0) >> 7));
  return others.reduce((sum, count) => sum + count, 0) > text.length / 100 || scripts.size > 4;
}
// PDF measures in points.
const PX = 96 / 72;
async function openDocument(engine, { bytes }) {
  const { document: loading, close } = engine.openPdf(bytes);
  const pdf = await loading.catch((error) => {
    close();
    throw error;
  });
  const sheets = await Promise.all(Array.from({ length: pdf.numPages }, (_, index) => pdf.getPage(index + 1)));
  const viewports = sheets.map((sheet) => sheet.getViewport({ scale: PX }));
  const pages = viewports.map(({ width, height }) => ({ width: Math.round(width), height: Math.round(height) }));
  async function goToTarget(target) {
    const place = typeof target === "string" ? await pdf.getDestination(target) : target;
    const [page] = place ?? [];
    if (page) goTo(typeof page === "number" ? page : await pdf.getPageIndex(page));
  }
  async function addLinks(layer, index) {
    for (const { subtype, url, dest, rect } of await sheets[index].getAnnotations()) {
      if (subtype !== "Link" || !(dest || /^https?:/i.test(url ?? ""))) continue;
      const [x1, y1] = viewports[index].convertToViewportPoint(rect[0], rect[1]);
      const [x2, y2] = viewports[index].convertToViewportPoint(rect[2], rect[3]);
      const link = document.createElement("a");
      link.href = url ?? "";
      if (dest) link.addEventListener("click", () => goToTarget(dest));
      link.style.cssText = "position:absolute;left:" + Math.min(x1, x2) + "px;top:" + Math.min(y1, y2)
        + "px;width:" + Math.abs(x2 - x1) + "px;height:" + Math.abs(y2 - y1) + "px";
      layer.append(link);
    }
  }
  /** Whether a picture covers most of the page. */
  async function isPicture(index) {
    const { fnArray, argsArray } = await sheets[index].getOperatorList();
    const { save, restore, transform, paintFormXObjectBegin, paintFormXObjectEnd } = engine.OPS;
    const pictures = [engine.OPS.paintImageXObject, engine.OPS.paintInlineImageXObject, engine.OPS.paintImageMaskXObject];
    const [left, bottom, right, top] = sheets[index].view;
    let matrix = new DOMMatrix();
    const saved = [];
    const covers = fnArray.some((action, at) => {
      if (action === save || action === paintFormXObjectBegin) saved.push(matrix);
      if (action === restore || action === paintFormXObjectEnd) matrix = saved.pop() ?? matrix;
      if (action === transform) matrix = matrix.multiply(new DOMMatrix([...argsArray[at]]));
      if (action === paintFormXObjectBegin && argsArray[at][0]) matrix = matrix.multiply(new DOMMatrix([...argsArray[at][0]]));
      // A picture fills the square from 0 to 1.
      return pictures.includes(action)
        && Math.abs(matrix.a * matrix.d - matrix.b * matrix.c) > (right - left) * (top - bottom) / 2;
    });
    // The picture would stay in memory.
    if (!near.has(index)) sheets[index].cleanup();
    return covers;
  }
  async function needsText(index) {
    const runs = await runsOf(index);
    if (runs.looksWrong) return "check";
    const { length } = simplify(runs.map(({ text }) => text).join(""));
    // Scanner apps and archives add a line of text to their pictures.
    return (length < 8 || (length < 200 && await isPicture(index).catch(() => false))) && "add";
  }
  const source = {
    pages,
    opened: () => startReading(source, { needsText, addText }),
    moved: readNear,
    beforeSearch: readAll,
    count: countOn,
    draw: (canvas, index, scale) => {
      const viewport = sheets[index].getViewport({ scale: PX * scale });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      return sheets[index].render({ canvas, viewport }).promise;
    },
    runs: async (index) => {
      const { items } = await sheets[index].getTextContent();
      const [a, b, c, d, e, f] = viewports[index].transform;
      const runs = items.filter(({ str }) => str).map(({ str, transform, width }) => {
        const [ta, tb, tc, td, x, y] = transform;
        const angle = Math.atan2(b * ta + d * tb, a * ta + c * tb);
        const h = Math.hypot(tc, td) * PX || 1;
        // The place is on the line under the letters. Most of a letter is above it.
        const rise = h * 0.85;
        return {
          text: str.replace(/[\\0-\\x1f]/g, " "),
          x: a * x + c * y + e + Math.sin(angle) * rise,
          y: b * x + d * y + f - Math.cos(angle) * rise,
          w: width * PX,
          h,
          angle,
        };
      });
      runs.looksWrong = looksWrong(items.map(({ str = "" }) => str).join(""));
      return runs;
    },
    addText: (layer, runs, index) => {
      addText(layer, runs);
      if (recognized[index]) addRecognized(layer, index, addText);
      void addLinks(layer, index);
    },
    close,
  };
  return source;
}`;

/** Pages that a file of the engines turned into HTML, see engines/drawings.ts. */
export const DRAWINGS_SCRIPT = `${STATIC_DRAWING}
async function openDocument(engine, { pages, pictures }) {
  const addresses = {};
  for (const [name, { bytes, type }] of Object.entries(pictures)) {
    addresses[name] = URL.createObjectURL(new Blob([bytes], { type }));
  }
  return {
    pages,
    element: (index) => {
      const element = document.createElement("div");
      element.className = "text";
      if (!pages[index].height) element.style.position = "relative";
      element.append(...staticNodes(pages[index].html, addresses));
      if (pages[index].isHidden) element.style.opacity = 0.4;
      return element;
    },
    close: () => Object.values(addresses).forEach((address) => URL.revokeObjectURL(address)),
  };
}`;
