import { diffIndices } from "node-diff3";

export type Encoding = "utf-8" | "utf-16le" | "utf-16be" | "euc-kr";

/** How a text is stored: everything about its bytes that the text itself does not say. */
export interface Format {
  encoding: Encoding;
  hasMark: boolean;
  /** The line break after each line, or the one they all have. */
  breaks: string | string[];
}

export interface TextFile {
  /** Without a byte order mark, and with \n for all line breaks. */
  text: string;
  format: Format;
}

const MARKS: [Encoding, number[]][] = [
  ["utf-8", [0xef, 0xbb, 0xbf]],
  ["utf-16le", [0xff, 0xfe]],
  ["utf-16be", [0xfe, 0xff]],
];

/** Null if this is not text in an encoding that could be written back without losses. */
export function decodeText(bytes: Uint8Array): TextFile | null {
  const mark = MARKS.find(([, letters]) => letters.every((byte, index) => bytes[index] === byte));
  const content = mark ? bytes.subarray(mark[1].length) : bytes;
  const candidates: Encoding[] = mark ? [mark[0]] : ["utf-8", ...withoutMark(bytes), "euc-kr"];
  for (const encoding of candidates) {
    const raw = decode(content, encoding);
    // Binary files can look like text.
    if (raw === null || raw.includes("\u0000")) continue;
    const breaks = raw.match(/\r\n|\r|\n/g) ?? [];
    const isUniform = breaks.every((item) => item === breaks[0]);
    const format = {
      encoding,
      hasMark: Boolean(mark),
      breaks: isUniform ? (breaks[0] ?? "\n") : [...breaks],
    };
    const file = { text: raw.replace(/\r\n?/g, "\n"), format };
    const again = encodeText(file.text, format, file.text);
    if (again.bytes && isEqual(again.bytes, bytes)) return file;
  }
  return null;
}

function decode(bytes: Uint8Array, encoding: Encoding): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Guesses UTF-16 from the zeros that Latin letters, spaces and line breaks have in it. */
function withoutMark(bytes: Uint8Array): Encoding[] {
  if (bytes.length % 2) return [];
  const zeros = [0, 0];
  const end = Math.min(bytes.length, 4096);
  for (let index = 0; index < end; index += 1) if (bytes[index] === 0) zeros[index % 2] += 1;
  if (zeros[1] > 0 && zeros[0] === 0) return ["utf-16le"];
  if (zeros[0] > 0 && zeros[1] === 0) return ["utf-16be"];
  return [];
}

export interface Encoded {
  bytes: Uint8Array | null;
  /** Letters that the encoding does not have. Then there are no bytes. */
  missing: string[];
}

/** `before` is the text that the format was read from. */
export function encodeText(text: string, format: Format, before: string): Encoded {
  const raw = applyBreaks(text, format.breaks, before);
  const [, mark] = MARKS.find(([encoding]) => encoding === format.encoding) ?? [];
  const head = format.hasMark && mark ? mark : [];
  let content: Uint8Array;
  if (format.encoding === "utf-8") {
    content = new TextEncoder().encode(raw);
  } else if (format.encoding === "euc-kr") {
    const encoded = encodeKorean(raw);
    if (encoded.missing.length) return { bytes: null, missing: encoded.missing };
    content = encoded.bytes;
  } else {
    content = new Uint8Array(raw.length * 2);
    const view = new DataView(content.buffer);
    for (let index = 0; index < raw.length; index += 1) {
      view.setUint16(index * 2, raw.charCodeAt(index), format.encoding === "utf-16le");
    }
  }
  const bytes = new Uint8Array(head.length + content.length);
  bytes.set(head);
  bytes.set(content, head.length);
  return { bytes, missing: [] };
}

function applyBreaks(text: string, breaks: string | string[], before: string): string {
  if (breaks === "\n") return text;
  const lines = text.split("\n");
  if (typeof breaks === "string") return lines.join(breaks);
  const kept = breaksFor(lines, before.split("\n"), breaks);
  return lines.map((line, index) => (index < kept.length ? line + kept[index] : line)).join("");
}

/** Lines that did not change keep their own break. The others get the most common one. */
function breaksFor(lines: string[], before: string[], breaks: string[]): string[] {
  const counts = new Map<string, number>();
  for (const item of breaks) counts.set(item, (counts.get(item) ?? 0) + 1);
  const [usual] = [...counts].reduce((best, other) => (other[1] > best[1] ? other : best));
  const result: string[] = [];
  let start = 0;
  let end = 0;
  const shared = Math.min(lines.length, before.length);
  while (start < shared && lines[start] === before[start]) start += 1;
  while (end < shared - start && lines.at(-1 - end) === before.at(-1 - end)) end += 1;
  let line = 0;
  let old = 0;
  const keepUntil = (target: number) => {
    while (old < target) {
      result[line] = breaks[old] ?? usual;
      line += 1;
      old += 1;
    }
  };
  const changes = diffIndices(
    before.slice(start, before.length - end),
    lines.slice(start, lines.length - end),
  );
  for (const { buffer1, buffer2 } of changes) {
    keepUntil(start + buffer1[0]);
    for (let index = 0; index < buffer2[1]; index += 1) {
      // A changed line keeps the break of the line that it replaces.
      result[line] = (index < buffer1[1] ? breaks[old + index] : undefined) ?? usual;
      line += 1;
    }
    old += buffer1[1];
  }
  keepUntil(before.length);
  return result.slice(0, lines.length - 1);
}

let korean: Map<string, number> | undefined;

/** Browsers can read this encoding but not write it, so the table comes from reading it once. */
function koreanTable(): Map<string, number> {
  if (korean) return korean;
  korean = new Map();
  const decoder = new TextDecoder("euc-kr");
  for (let first = 0x81; first <= 0xfe; first += 1) {
    for (let second = 0x41; second <= 0xfe; second += 1) {
      const letter = decoder.decode(new Uint8Array([first, second]));
      if (letter.length === 1 && letter !== "\ufffd" && !korean.has(letter)) {
        korean.set(letter, first * 256 + second);
      }
    }
  }
  return korean;
}

function encodeKorean(text: string): { bytes: Uint8Array; missing: string[] } {
  const table = koreanTable();
  const bytes: number[] = [];
  const missing = new Set<string>();
  for (const letter of text) {
    const code = letter.codePointAt(0) ?? 0;
    if (code < 0x80) {
      bytes.push(code);
      continue;
    }
    const pair = table.get(letter);
    if (pair === undefined) missing.add(letter);
    else bytes.push(pair >> 8, pair & 0xff);
  }
  return { bytes: new Uint8Array(bytes), missing: [...missing] };
}

const isEqual = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, index) => byte === b[index]);
