import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { HwpDocument, initSync } from "./vendor/rhwp.js";
import wasm from "./vendor/rhwp-wasm.json";

const EXTENSIONS = [".hwp", ".hwpx"];
const MAX_BYTES = 200 * 1024 * 1024;
const MAX_OPEN = 3;
const IDLE_MS = 5 * 60_000;

interface OpenDocument {
  version: string;
  document: HwpDocument;
  /** The lines of each page, simplified. Reading them takes a second for a hundred pages. */
  lines?: Promise<string[][]>;
  timer: NodeJS.Timeout;
}

/** The documents used last, oldest first. Parsed documents take much more memory than files. */
const open = new Map<string, OpenDocument>();
let isLoaded = false;

export async function openDocument(filePath: string) {
  const { version, document } = await load(filePath);
  const pages = Array.from({ length: document.pageCount() }, (_, page) => {
    const { width, height } = JSON.parse(document.getPageInfo(page)) as {
      width: number;
      height: number;
    };
    return { width, height };
  });
  return { version, pages };
}

export async function renderPage(input: { path: string; version: string; page: number }) {
  const { document } = await loadVersion(input);
  return { svg: document.renderPageSvg(input.page) };
}

export async function countMatches(input: { path: string; version: string; query: string }) {
  const { lines } = await pageLines(input);
  return { counts: lines.map((page) => page.join("").split(input.query).length - 1) };
}

/** Takes the text from the drawn pages, because rhwp's own page text leaves out tables. */
export async function pageLines(input: { path: string; version: string }) {
  const entry = await loadVersion(input);
  entry.lines ??= readLines(input.path, entry);
  return { lines: await entry.lines };
}

async function loadVersion(input: { path: string; version: string }): Promise<OpenDocument> {
  const entry = await load(input.path);
  if (entry.version !== input.version) throw new Error("The file changed");
  return entry;
}

async function readLines(filePath: string, entry: OpenDocument): Promise<string[][]> {
  const lines: string[][] = [];
  for (let page = 0; page < entry.document.pageCount(); page += 1) {
    lines.push(linesOf(entry.document.renderPageSvg(page)));
    // Let requests for pages through. The document may be closed meanwhile.
    await new Promise(setImmediate);
    if (open.get(filePath) !== entry) throw new Error("The document was closed");
  }
  return lines;
}

/** The same as `simplify` in the panel's frame. */
function simplify(text: string): string {
  return Array.from(text.replace(/\s+/g, ""), (letter) => letter.toLowerCase()).join("");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Every letter is drawn on its own. Letters next to each other make a line. */
function linesOf(svg: string): string[] {
  const lines: string[] = [];
  let previous = { x: 0, y: 0 };
  for (const [, attributes, content] of svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const number = (name: string) =>
      Number(new RegExp(` ${name}="([^"]*)"`).exec(attributes)?.[1] ?? 0);
    const [, moveX = 0, moveY = 0] = /translate\(([-\d.]+)[ ,]+([-\d.]+)/.exec(attributes) ?? [];
    const x = number("x") + Number(moveX);
    const y = number("y") + Number(moveY);
    const size = number("font-size");
    const isNext =
      Math.abs(y - previous.y) < size / 2 && x >= previous.x && x - previous.x < size * 3;
    const text = simplify(decode(content));
    if (isNext && lines.length) lines[lines.length - 1] += text;
    else lines.push(text);
    previous = { x, y };
  }
  return lines.filter(Boolean);
}

function decode(content: string): string {
  return content
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (entity, hex, decimal, name) => {
      if (name) return ENTITIES[name] ?? entity;
      return String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal));
    });
}

export function closeAll(): void {
  [...open.keys()].forEach(close);
}

async function load(filePath: string): Promise<OpenDocument> {
  if (!path.isAbsolute(filePath) || !EXTENSIONS.includes(path.extname(filePath).toLowerCase())) {
    throw new Error("Not an HWP or HWPX file");
  }
  const { size, mtimeMs } = await stat(filePath);
  if (size > MAX_BYTES) throw new Error("The file is larger than 200 MB");
  const version = `${size}:${mtimeMs}`;
  let entry = open.get(filePath);
  if (entry?.version !== version) {
    const bytes = await readFile(filePath);
    // Another request may have opened it meanwhile. From here on, nothing waits.
    entry = open.get(filePath);
    if (entry?.version !== version) {
      close(filePath);
      entry = { version, document: parse(bytes), timer: setTimeout(() => {}, 0) };
    }
  }
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => close(filePath), IDLE_MS);
  open.delete(filePath);
  open.set(filePath, entry);
  for (const oldest of [...open.keys()].slice(0, -MAX_OPEN)) close(oldest);
  return entry;
}

function parse(bytes: Uint8Array): HwpDocument {
  if (!isLoaded) {
    initSync({ module: brotliDecompressSync(Buffer.from(wasm.brotli, "base64")) });
    isLoaded = true;
  }
  try {
    return new HwpDocument(bytes);
  } catch (error) {
    // rhwp throws strings.
    throw error instanceof Error ? error : new Error(String(error));
  }
}

function close(filePath: string): void {
  const entry = open.get(filePath);
  if (!entry) return;
  clearTimeout(entry.timer);
  open.delete(filePath);
  entry.document.free();
}
