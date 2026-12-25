import { align, type Hunk } from "../viewer/align";
import { type Change, compareText, type Line, type Place, squash, wordsOf } from "../viewer/compare";
import { PAUSE } from "../viewer/comparer";

// What somebody else changed in the text, and where that is while the user goes on writing. The
// marks belong to the view. They never get into the document, its history or the clipboard.

/** Text of a line, or a single thing in it such as a picture. */
export interface Piece {
  /** How many letters of the line come before it. */
  start: number;
  /** Where it is in the editor. */
  from: number;
  to: number;
  text: string;
  /** Its text is how it is written, so there are no places inside it. */
  isWhole?: boolean;
}

/** A paragraph, or a line of code or plain text. */
export interface TextLine extends Line {
  pieces: Piece[];
  /** Something that is marked as a whole, such as a diagram. */
  block?: Block;
  /** What is around the text: the kind of block, its list and whether that is checked. */
  kind: string;
  /** The same for lines that are known to be the same. */
  content?: { eq(other: never): boolean };
  /** What each letter looks like, with the spaces before it. */
  looks(): Look[];
  /** How it is written in the file. */
  source?(): string;
}

export interface Block {
  from: number;
  to: number;
  /** Only the caption of the table there. */
  isCaption?: boolean;
}

export interface Look {
  space: string;
  format: string;
}

/** A change with its places in letters from the start of the text. */
export interface Found {
  kind: Change["kind"];
  ranges: { at: number; length: number }[];
  /** Where the old text was. */
  old?: string;
  gap?: Pick<Place, "at" | "isLineStart">;
  from?: Pick<Place, "at" | "isLineStart">;
}

/** A place in the editor that belongs to a change. */
export interface Mark {
  /** The index of the change, or -1. */
  change: number;
  /**
   * `old` leads to text that is gone, and `from` is the old place of text that moved. `noted` is
   * text that someone is writing a note about.
   */
  kind: "added" | "moved" | "old" | "from" | "noted";
  from: number;
  /** The same as `from` for a place between two letters. */
  to: number;
  isBlock?: boolean;
  isCaption?: boolean;
  /** Between the line at `from` and the one above it. */
  isAbove?: boolean;
  /** At the end of the letter before `from`, not at the start of the next one. */
  isAfter?: boolean;
}

/** How a mark looks, or nothing if it is drawn beside the text. */
export function classOf({ kind, change }: Mark, current: number): string | null {
  if (kind === "noted") return "noted";
  if (kind !== "added" && kind !== "moved") return null;
  return `change-${kind}${change === current ? " change-current" : ""}`;
}

/** `from` to `to` were replaced by what is now between `newFrom` and `newTo`. */
export interface Edit {
  from: number;
  to: number;
  newFrom: number;
  newTo: number;
}

// Versions

const partsOf = (text: string) => text.match(/[\p{L}\p{N}]+|[ \t]+|[\s\S]/gu) ?? [];
const rowsOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** What differs between two texts, by words within lines, as places in both. */
export function differences(a: string, b: string): Hunk[] {
  const [rowsA, rowsB] = [rowsOf(a), rowsOf(b)];
  const [startsA, startsB] = [startsOf(rowsA), startsOf(rowsB)];
  return align(rowsA, rowsB).flatMap((rows) => {
    const partsA = partsOf(a.slice(startsA[rows.a0], startsA[rows.a1]));
    const partsB = partsOf(b.slice(startsB[rows.b0], startsB[rows.b1]));
    const [inA, inB] = [startsOf(partsA, startsA[rows.a0]), startsOf(partsB, startsB[rows.b0])];
    return align(partsA, partsB).map(({ a0, a1, b0, b1 }) => ({ a0: inA[a0], a1: inA[a1], b0: inB[b0], b1: inB[b1] }));
  });
}

function startsOf(parts: readonly string[], start = 0): number[] {
  const starts = [start];
  for (const part of parts) starts.push(starts[starts.length - 1] + part.length);
  return starts;
}

/**
 * Somebody else turned `base` into `last`, and then the user turned that into `mine`. Returns the
 * base with only the changes of the user, so that comparing it with `mine` tells what the others
 * changed. Where the user went on in their text, what the user wrote counts as the user's.
 */
export function rebase(base: string, last: string, mine: string): string {
  if (base === last) return mine;
  if (last === mine || base === mine) return base;
  const others = differences(base, last);
  const isDone = new Set<Hunk>();
  let next = 0;
  let result = "";
  /** Adds a part of `last` that the user kept, as it was in the base. */
  const keep = (start: number, end: number) => {
    let at = start;
    for (; next < others.length; next += 1) {
      const hunk = others[next];
      const { a0, a1, b0, b1 } = hunk;
      const isDeletion = b0 === b1;
      if (b0 > end || (b0 === end && !isDeletion)) break;
      if (b1 < at || (b1 === at && !isDeletion)) continue;
      result += last.slice(at, Math.max(at, b0));
      if (!isDone.has(hunk)) result += base.slice(a0, a1);
      isDone.add(hunk);
      at = Math.min(b1, end);
      // The rest of it is behind something that the user wrote.
      if (b1 > end) return;
    }
    result += last.slice(at, end);
  };
  let at = 0;
  for (const { a0, a1, b0, b1 } of differences(last, mine)) {
    keep(at, a0);
    const own = mine.slice(b0, b1);
    // The words of the base must not run into those that were written between the new ones.
    const isInside = others.some((hunk) => hunk.b0 < a0 && a0 < hunk.b1);
    if (isInside && /\S$/.test(result) && /^\S/.test(own)) result += " ";
    result += own;
    at = a1;
  }
  keep(at, last.length);
  return result;
}

/** The text before the changes that are marked, which are those of one series of saves. */
export class Series {
  private base: string | null = null;
  private last = "";
  private changedAt = -Infinity;

  /** Somebody else turned `before`, which has all changes of the user, into `after`. */
  add(before: string, after: string, now: number): void {
    this.base = this.base === null || now - this.changedAt > PAUSE ? before : rebase(this.base, this.last, before);
    this.last = after;
    this.changedAt = now;
  }

  /** What to compare the text with, or null if only the user changed it. */
  baseOf(text: string): string | null {
    if (this.base === null) return null;
    this.base = rebase(this.base, this.last, text);
    this.last = text;
    return this.base;
  }
}

// Comparing

const lettersOf = (lines: readonly TextLine[]) => startsOf(lines.map(({ text }) => squash(text)));

/** More letters than this take too long. The other formats have the same limit. */
const MAX_LETTERS = 2_500_000;
export const isTooLarge = (text: string) => text.length > MAX_LETTERS;

/** What changed, in the order of the new version. Not only words count here, but also their form. */
export function compareLines(before: readonly TextLine[], after: readonly TextLine[]): Found[] {
  const found = compareText([[...before]], [[...after]]).map(({ kind, places, old, from }): Found => {
    const ranges = places.filter(({ text }) => text).map(({ at, text }) => ({ at, length: text.length }));
    const [{ at, isLineStart }] = places;
    return {
      kind,
      ranges,
      ...(old === undefined ? {} : { old, gap: { at, isLineStart } }),
      ...(from ? { from: { at: from.at, isLineStart: from.isLineStart } } : {}),
    };
  });
  return [...found, ...compareForms(before, after)].sort((one, other) => startOf(one) - startOf(other));
}

const startOf = ({ ranges, gap }: Found) => ranges[0]?.at ?? gap?.at ?? 0;

/** Text with the same letters in another form: a box that is checked now, bold text, a space. */
function compareForms(before: readonly TextLine[], after: readonly TextLine[]): Found[] {
  const [textsA, textsB] = [before, after].map((lines) => lines.map(({ text }) => squash(text)));
  const starts = startsOf(textsB);
  const found: Found[] = [];
  /** The last line of a change of whole lines, which can go on in the next one. */
  let open = -2;
  const add = (line: number, { from, to, old }: Part) => {
    const range = { at: starts[line] + from, length: to - from };
    const isWhole = range.length === textsB[line].length;
    const last = found[found.length - 1];
    // A list with other bullets is one change, not one for each item.
    if (isWhole && open === line - 1) {
      last.ranges[0].length += range.length;
      last.old = `${last.old}\n${old}`;
    } else found.push({ kind: "edited", ranges: [range], old, gap: { at: range.at } });
    open = isWhole ? line : -2;
  };
  let at = { a: 0, b: 0 };
  const end = { a0: before.length, a1: before.length, b0: after.length, b1: after.length };
  for (const { a0, a1, b0, b1 } of [...align(textsA, textsB), end]) {
    for (; at.a < a0; at = { a: at.a + 1, b: at.b + 1 }) {
      const part = textsB[at.b] ? compareForm(before[at.a], after[at.b]) : null;
      if (part) add(at.b, part);
      // What is above and below an empty line can still be one change.
      else if (!textsB[at.b] && open === at.b - 1) open = at.b;
    }
    for (const [line, other] of pairsIn(before.slice(a0, a1), after.slice(b0, b1))) {
      for (const part of compareWords(before[a0 + line], after[b0 + other])) add(b0 + other, part);
    }
    at = { a: a1, b: b1 };
  }
  return found;
}

/** Letters of a line that look different now, and how that was written before. */
interface Part {
  from: number;
  to: number;
  old: string;
}

const sourceOf = (line: TextLine) => line.source?.() ?? line.text;
const wordsIn = ({ words, text }: TextLine) => words ?? wordsOf(text);

function compareForm(a: TextLine, b: TextLine): Part | null {
  const { length } = squash(b.text);
  if (a.kind !== b.kind) return { from: 0, to: length, old: sourceOf(a) };
  if (a === b || (a.text === b.text && (!a.content || (b.content && a.content.eq(b.content as never))))) return null;
  const [before, after] = [a.looks(), b.looks()];
  const differs = (index: number) => before[index].space !== after[index].space || before[index].format !== after[index].format;
  let from = 0;
  while (from < length && !differs(from)) from += 1;
  if (from === length) return null;
  let to = length;
  while (!differs(to - 1)) to -= 1;
  // Another space changes the words on both sides of it, and one at the start the whole line.
  if (before[0].space !== after[0].space) [from, to] = [0, length];
  else if (before[from].space !== after[from].space) from -= 1;
  while (from > 0 && !after[from].space) from -= 1;
  while (to < length && !after[to].space) to += 1;
  const isSpace = before.every(({ format }, index) => format === after[index].format);
  return { from, to, old: isSpace ? textBetween(a, from, to) : sourceOf(a) };
}

/** Looking for the old version of a line takes too long in a text that is all new. */
const MAX_PAIRED = 200;

/** Lines of which only some words changed, as places in both lists. */
function pairsIn(before: readonly TextLine[], after: readonly TextLine[]): [number, number][] {
  if (!before.length || before.length > MAX_PAIRED || after.length > MAX_PAIRED) return [];
  const words = before.map(wordsIn);
  const pairs: [number, number][] = [];
  let first = 0;
  after.forEach((line, other) => {
    const own = wordsIn(line);
    const found = words.findIndex((old, index) => {
      if (index < first || !old.length) return false;
      const left = new Map<string, number>();
      for (const word of old) left.set(word, (left.get(word) ?? 0) + 1);
      let same = 0;
      for (const word of own) {
        const count = left.get(word) ?? 0;
        if (count) same += 1;
        left.set(word, count - 1);
      }
      return same * 2 >= Math.min(own.length, old.length) && same * 3 >= Math.max(own.length, old.length);
    });
    if (found < 0) return;
    pairs.push([found, other]);
    first = found + 1;
  });
  return pairs;
}

/** The same for a line with other words. Those have marks of their own. */
function compareWords(a: TextLine, b: TextLine): Part[] {
  if (a.kind !== b.kind) return [{ from: 0, to: squash(b.text).length, old: sourceOf(a) }];
  if (!a.content || a.block) return [];
  const [wordsA, wordsB] = [wordsIn(a), wordsIn(b)];
  const [startsA, startsB] = [startsOf(wordsA), startsOf(wordsB)];
  const [before, after] = [a.looks(), b.looks()];
  const parts: Part[] = [];
  let at = { a: 0, b: 0 };
  for (const { a0, a1, b0, b1 } of [...align(wordsA, wordsB), { a0: wordsA.length, a1: 0, b0: 0, b1: 0 }]) {
    for (; at.a < a0; at = { a: at.a + 1, b: at.b + 1 }) {
      const [from, to] = [startsB[at.b], startsB[at.b + 1]];
      const shift = startsA[at.a] - from;
      if (after.slice(from, to).every(({ format }, index) => format === before[from + shift + index].format)) continue;
      const last = parts[parts.length - 1];
      if (last?.to === from) last.to = to;
      else parts.push({ from, to, old: sourceOf(a) });
    }
    at = { a: a1, b: b1 };
  }
  return parts;
}

/** A part of the text with its spaces. */
function textBetween({ text }: Line, from: number, to: number): string {
  let letter = 0;
  let start = 0;
  for (let at = 0; at < text.length; at += 1) {
    if (/\s/.test(text[at])) continue;
    if (letter === from) start = from === 0 ? 0 : at;
    letter += 1;
    if (letter === to) return text.slice(start, at + 1);
  }
  return text.slice(start);
}

// Places

/** Where the changes are in the editor. */
export function marksOf(changes: readonly Found[], lines: readonly TextLine[]): Mark[] {
  const starts = lettersOf(lines);
  const count = starts[starts.length - 1];
  /** The line that a letter is in. Lines without letters have none. */
  const lineAt = (letter: number) => {
    let low = 0;
    let high = lines.length - 1;
    while (low < high) {
      const half = (low + high) >> 1;
      if (starts[half + 1] <= letter) low = half + 1;
      else high = half;
    }
    return low;
  };
  const gapAt = (change: number, kind: "old" | "from", { at, isLineStart }: Pick<Place, "at" | "isLineStart">, isBefore: boolean): Mark => {
    if (!count) return { change, kind, from: 0, to: 0 };
    const isAfter = !isBefore && !isLineStart && at > 0;
    const letter = isAfter ? at - 1 : Math.min(at, count - 1);
    const line = lineAt(letter);
    const { block } = lines[line];
    if (block) return { change, kind, ...block, isBlock: true, isAbove: !isBefore && isLineStart, isAfter };
    const place = placeIn(lines[line], letter - starts[line], isAfter);
    return { change, kind, from: place, to: place, isAfter, isAbove: !isBefore && isLineStart };
  };
  const marks: Mark[] = [];
  changes.forEach(({ kind, ranges, gap, from }, change) => {
    for (const { at, length } of ranges) {
      const color = kind === "moved" ? "moved" : "added";
      for (let line = lineAt(at); line < lines.length && starts[line] < at + length; line += 1) {
        if (starts[line] === starts[line + 1]) continue;
        const first = Math.max(at, starts[line]) - starts[line];
        const last = Math.min(at + length, starts[line + 1]) - starts[line];
        const { block } = lines[line];
        if (block) marks.push({ change, kind: color, ...block, isBlock: true });
        else marks.push({ change, kind: color, from: placeIn(lines[line], first, false), to: placeIn(lines[line], last - 1, true) });
      }
    }
    if (gap) marks.push(gapAt(change, "old", gap, ranges.length > 0));
    if (from) marks.push(gapAt(change, "from", from, false));
  });
  return marks;
}

/** The place before or after a letter of a line. */
export function placeIn({ pieces }: TextLine, letter: number, isAfter: boolean): number {
  const piece = pieces.reduce((found, next) => (next.start <= letter ? next : found), pieces[0]);
  if (piece.isWhole) return isAfter ? piece.to : piece.from;
  let left = letter - piece.start;
  for (let at = 0; at < piece.text.length; at += 1) {
    if (/\s/.test(piece.text[at])) continue;
    if (left === 0) return piece.from + at + (isAfter ? 1 : 0);
    left -= 1;
  }
  return piece.to;
}

/**
 * Moves marks along with the text. What was written into them is not part of them, and those whose
 * text is gone are gone, too. `edits` are in order. `isHit` tells if a mark has another form now.
 */
export function mapMarks(marks: readonly Mark[], edits: readonly Edit[]): { marks: Mark[]; isHit: boolean } {
  let isHit = false;
  const shiftAt = (place: number, isAfterEdit: boolean) => {
    let shift = 0;
    for (const { from, to, newTo } of edits) {
      if (to < place || (to === place && (isAfterEdit || from < to))) shift = newTo - to;
      else break;
    }
    return place + shift;
  };
  const result = marks.flatMap((mark): Mark[] => {
    const { from, to } = mark;
    if (from === to) {
      if (edits.some((edit) => edit.from < from && from < edit.to)) {
        isHit = true;
        return [];
      }
      const place = shiftAt(from, !mark.isAfter);
      return [{ ...mark, from: place, to: place }];
    }
    const touching = edits.filter((edit) => edit.from < to && edit.to > from);
    if (!touching.length) {
      // Between the two shifts, there is nothing but what was written right before or behind it.
      const start = shiftAt(from, true);
      return [{ ...mark, from: start, to: start + to - from }];
    }
    isHit = true;
    if (mark.isBlock) return [];
    const parts: Mark[] = [];
    let start = from;
    let shift = shiftAt(from, true) - from;
    for (const edit of touching) {
      if (edit.from > start) parts.push({ ...mark, from: start + shift, to: edit.from + shift });
      start = Math.max(start, edit.to);
      shift = edit.newTo - edit.to;
    }
    if (start < to) parts.push({ ...mark, from: start + shift, to: to + shift });
    return parts;
  });
  return { marks: result, isHit };
}

/** The text between two places of the editor, line by line. */
export function readLines(lines: readonly TextLine[], from: number, to: number): { texts: string[]; first: number; last: number } | null {
  const texts: string[] = [];
  let first = -1;
  let last = -1;
  for (const { pieces, block, text: whole } of lines) {
    const start = block?.from ?? pieces[0]?.from;
    const end = block?.to ?? pieces[pieces.length - 1]?.to;
    if (start === undefined || end <= from || start >= to) continue;
    const parts = pieces.map((piece) => {
      if (piece.to <= from || piece.from >= to) return "";
      return piece.isWhole ? piece.text : piece.text.slice(Math.max(0, from - piece.from), to - piece.from);
    });
    const text = block ? whole : parts.join("");
    if (!text.trim()) continue;
    texts.push(text);
    if (first < 0) first = Math.max(from, start);
    last = Math.min(to, end);
  }
  return texts.length ? { texts, first, last } : null;
}
