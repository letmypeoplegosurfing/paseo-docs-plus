import { align, type Hunk } from "./align";

/** A line or paragraph as it appears on a page. */
export interface Line {
  text: string;
  /** For lines of a table cell, which do not go on in the next line. */
  isCell?: boolean;
  /**
   * Its words, if they are not to be found by their letters. A formula or a picture is one word,
   * which changes as a whole. Together, they are the text without spaces.
   */
  words?: string[];
}

/** A place on a page of the new version. It counts letters without spaces. */
export interface Place {
  page: number;
  at: number;
  /** Without spaces. Empty where something was deleted. */
  text: string;
  /** For something deleted before the line that starts here. */
  isLineStart?: boolean;
}

export interface Change {
  kind: "added" | "edited" | "deleted" | "moved";
  /** Text that goes on on the next page has a place on both. */
  places: Place[];
  /** The text before, with its spaces. */
  old?: string;
  /** Where moved text was, as a place in the new version, and its page in the old one. */
  from?: Place & { oldPage: number };
}

export const squash = (text: string) => text.replace(/\s+/g, "");
/** Chinese and Japanese have no spaces between words, so there each letter counts. */
const WORD =
  /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]|(?:(?![\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}])[\p{L}\p{N}\p{M}])+(?:[.,:]\p{N}+)*|\S/gu;
export const wordsOf = (text: string): string[] => text.match(WORD) ?? [];

interface StreamLine {
  /** Where it is in the stream. */
  start: number;
  length: number;
  page: number;
  /** Where it is on its page. */
  at: number;
  isCell: boolean;
}

/** The letters of a document in one row, without spaces, page numbers, headers and footers. */
interface Stream {
  letters: string;
  words: string[];
  /** Where each word starts, and the end. */
  starts: number[];
  /** Whether a word starts or ends at a letter. */
  isEdge: Uint8Array;
  lines: StreamLine[];
  /** The text with spaces, and where each letter is in there. */
  raw: string;
  rawAt: Int32Array;
}

/** Tells what changed between two versions, in the order of the new one. */
export function compareText(before: Line[][], after: Line[][]): Change[] {
  const running = new Set([...runningLines(before), ...runningLines(after)]);
  const a = streamOf(before, running);
  const b = streamOf(after, running);
  const hunks = differences(a, b).map((hunk, index, all) => slide(a, b, hunk, all[index - 1], all[index + 1]));
  const moves = findMoves(a, b, hunks);
  const rest = tidy(a, b, splitCells(a, b, withoutMoves(a, b, hunks, moves)));
  const changes = [
    ...compareRunning(before, after, running),
    ...rest.map((hunk) => changeOf(a, b, hunk)),
    ...moves.flatMap((move) => moveOf(a, b, hunks, move)),
  ];
  return changes.sort(({ places: [one] }, { places: [other] }) => one.page - other.page || one.at - other.at);
}

// Headers, footers and page numbers move through the text when it gets longer, so they are compared
// apart.
const EDGE_LINES = 8;
const formOf = (text: string) => squash(text).replace(/\d+/g, "#");
/** Where a line is, counted from the start and from the end of its page. */
const edgesOf = (index: number, { length }: Line[]) =>
  [index < EDGE_LINES && index, index >= length - EDGE_LINES && index - length].filter((place) => place !== false);

type Running = Set<string>;
const isRunning = (running: Running, text: string, index: number, lines: Line[]) => {
  const places = edgesOf(index, lines);
  if (!places.length) return false;
  const form = formOf(text);
  return running.has(form) || places.some((place) => running.has(`${place} ${form}`));
};

/** Whether a number goes up with the pages. Others that only differ in their digits are content. */
function countsPages(found: { page: number; text: string }[]): boolean {
  const numbers = found.map(({ text }) => (text.match(/\d+/g) ?? []).map(Number));
  return numbers[0].some((_, at) => {
    const steps = found.slice(1).filter(({ page }, index) =>
      numbers[index + 1][at] - numbers[index][at] === page - found[index].page);
    // Sections can start again with 1.
    return steps.length > 0 && steps.length >= (found.length - 1) / 2;
  });
}

/**
 * Lines at the same place of many pages: the forms of those with the same text, and the places with
 * the forms of those that count the pages. Text that repeats elsewhere too, as in a form to fill in,
 * is none.
 */
function runningLines(pages: Line[][]): string[] {
  const found = new Map<string, { page: number; text: string; isCell?: boolean }[]>();
  const all = new Map<string, number>();
  pages.forEach((lines, page) => {
    lines.forEach(({ text, isCell }, index) => {
      const form = formOf(text);
      all.set(form, (all.get(form) ?? 0) + 1);
      for (const place of edgesOf(index, lines)) {
        const key = `${place} ${form}`;
        if (!found.has(key)) found.set(key, []);
        found.get(key)!.push({ page, text: squash(text), isCell });
      }
    });
  });
  return [...found].flatMap(([key, lines]) => {
    if (lines.length < Math.max(2, pages.length / 3)) return [];
    const form = key.slice(key.indexOf(" ") + 1);
    if (lines.some(({ text }) => text !== lines[0].text)) {
      return !lines.some(({ isCell }) => isCell) && countsPages(lines) ? [key] : [];
    }
    return lines.length >= all.get(form)! / 2 ? [form] : [];
  });
}

function compareRunning(before: Line[][], after: Line[][], running: Running): Change[] {
  const read = (pages: Line[][]) => {
    /** The texts of each form with their places. */
    const forms = new Map<string, Map<string, { places: Place[]; raw: string }>>();
    pages.forEach((lines, page) => {
      let at = 0;
      lines.forEach(({ text }, index) => {
        const letters = squash(text);
        const form = formOf(text);
        // Nobody looks for changes in bare page numbers.
        if (/\p{L}/u.test(form) && isRunning(running, text, index, lines)) {
          const texts = forms.get(form) ?? new Map();
          forms.set(form, texts);
          const { places } = texts.get(letters) ?? { places: [] };
          texts.set(letters, { places: [...places, { page, at, text: letters }], raw: text });
        }
        at += letters.length;
      });
    });
    return forms;
  };
  const old = read(before);
  const next = read(after);
  const gone = [...old].filter(([form]) => !next.has(form)).map(([, texts]) => [...texts.values()][0].raw);
  const changes: Change[] = [];
  for (const [form, texts] of next) {
    const known = old.get(form);
    // More than one text of a form means that it counts the pages.
    if (known && (known.size > 1 || texts.size > 1 || texts.has([...known.keys()][0]))) continue;
    const places = [...texts.values()].flatMap((text) => text.places);
    const text = known ? [...known.values()][0].raw : gone.shift();
    changes.push(text === undefined ? { kind: "added", places } : { kind: "edited", places, old: text });
  }
  for (const text of gone) {
    changes.push({ kind: "deleted", places: [{ page: 0, at: 0, text: "", isLineStart: true }], old: text });
  }
  return changes;
}

function streamOf(pages: Line[][], running: Running): Stream {
  const lines: StreamLine[] = [];
  const texts: string[] = [];
  const words: string[] = [];
  const starts: number[] = [];
  const letters: string[] = [];
  let length = 0;
  pages.forEach((page, number) => {
    let at = 0;
    page.forEach(({ text, isCell = false, words: known }, index) => {
      const own = squash(text);
      if (own && !isRunning(running, text, index, page)) {
        let start = length;
        for (const word of known ?? wordsOf(text)) {
          words.push(word);
          starts.push(start);
          start += word.length;
        }
        lines.push({ start: length, length: own.length, page: number, at, isCell });
        letters.push(own);
        texts.push(text.trim());
        length += own.length;
      }
      at += own.length;
    });
  });
  starts.push(length);
  const isEdge = new Uint8Array(length + 1);
  for (const start of starts) isEdge[start] = 1;
  const raw = texts.join("\n");
  const rawAt = new Int32Array(length + 1);
  let letter = 0;
  for (let at = 0; at < raw.length; at += 1) if (/\S/.test(raw[at])) rawAt[letter++] = at;
  return { letters: letters.join(""), words, starts, isEdge, lines, raw, rawAt };
}

/** Compares lines first, which is fast, and then the words of those that differ. */
function differences(a: Stream, b: Stream): Hunk[] {
  const textsOf = ({ letters, lines }: Stream) =>
    lines.map(({ start, length }) => letters.slice(start, start + length));
  const lineStart = ({ lines, letters }: Stream, index: number) => lines[index]?.start ?? letters.length;
  const wordAt = ({ starts }: Stream, letter: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const half = (low + high) >> 1;
      if (starts[half] < letter) low = half + 1;
      else high = half;
    }
    return low;
  };
  return align(textsOf(a), textsOf(b)).flatMap(({ a0, a1, b0, b1 }) => {
    const fromA = wordAt(a, lineStart(a, a0));
    const fromB = wordAt(b, lineStart(b, b0));
    const wordsA = a.words.slice(fromA, wordAt(a, lineStart(a, a1)));
    const wordsB = b.words.slice(fromB, wordAt(b, lineStart(b, b1)));
    return align(wordsA, wordsB).flatMap((hunk) =>
      refine(a, b, {
        a0: a.starts[fromA + hunk.a0],
        a1: a.starts[fromA + hunk.a1],
        b0: b.starts[fromB + hunk.b0],
        b1: b.starts[fromB + hunk.b1],
      }),
    );
  });
}

/**
 * A line can end inside a word, and after a change it ends elsewhere. So what the words do not
 * have in common is compared by letters. Only parts between edges of words count as the same.
 */
const MAX_REFINED = 3000;
function refine(a: Stream, b: Stream, hunk: Hunk): Hunk[] {
  const { a0, a1, b0, b1 } = hunk;
  const one = a.letters.slice(a0, a1);
  const other = b.letters.slice(b0, b1);
  if (one === other) return [];
  if (!one || !other || one.length + other.length > MAX_REFINED) return [hunk];
  const end = { a0: one.length, a1: one.length, b0: other.length, b1: other.length };
  const same: Hunk[] = [];
  let last = { a: 0, b: 0 };
  for (const next of [...align(one.split(""), other.split("")), end]) {
    const isEdge = (offset: number) =>
      a.isEdge[a0 + last.a + offset] && b.isEdge[b0 + last.b + offset];
    let from = 0;
    let to = next.a0 - last.a;
    while (from < to && !isEdge(from)) from += 1;
    while (to > from && !isEdge(to)) to -= 1;
    if (to > from) same.push({ a0: last.a + from, a1: last.a + to, b0: last.b + from, b1: last.b + to });
    last = { a: next.a1, b: next.b1 };
  }
  const hunks: Hunk[] = [];
  let at = { a: 0, b: 0 };
  for (const part of [...same, end]) {
    if (at.a < part.a0 || at.b < part.b0) {
      hunks.push({ a0: a0 + at.a, a1: a0 + part.a0, b0: b0 + at.b, b1: b0 + part.b0 });
    }
    at = { a: part.a1, b: part.b1 };
  }
  return hunks;
}

/**
 * In "One. Two. Three.", the added part can be "Two." or ". Two". It should be the one that starts
 * a line or follows the end of a sentence.
 */
function slide(a: Stream, b: Stream, hunk: Hunk, last?: Hunk, next?: Hunk): Hunk {
  const { a0, a1, b0, b1 } = hunk;
  if (a0 < a1 && b0 < b1) return hunk;
  const isAdded = b0 < b1;
  const { letters, isEdge } = isAdded ? b : a;
  const [from, to] = isAdded ? [b0, b1] : [a0, a1];
  // Only through text that is the same in both.
  const least = (isAdded ? last?.b1 : last?.a1) ?? 0;
  const most = (isAdded ? next?.b0 : next?.a0) ?? letters.length;
  const isLineStart = (at: number) => startsLine(isAdded ? b : a, at);
  const scoreOf = (at: number) =>
    !isEdge[at] || !isEdge[at + to - from] ? -1
    : isLineStart(at) && isLineStart(at + to - from) ? 3
    : /[.!?。！？]/.test(letters[at - 1] ?? ".") ? 2
    : isLineStart(at) ? 1
    : 0;
  let best = { by: 0, score: scoreOf(from) };
  const look = (step: 1 | -1) => {
    for (let by = 0; ; by += step) {
      const [leaves, enters] = step > 0 ? [from + by, to + by] : [to + by - 1, from + by - 1];
      if (enters < least || enters >= most || letters[leaves] !== letters[enters]) return;
      const score = scoreOf(from + by + step);
      if (score > best.score) best = { by: by + step, score };
    }
  };
  look(1);
  look(-1);
  const { by } = best;
  return { a0: a0 + by, a1: a1 + by, b0: b0 + by, b1: b1 + by };
}

/** Joins changes around a word or two that only happen to be the same. */
const MAX_JOINED = 10;
function tidy(a: Stream, b: Stream, hunks: Hunk[]): Hunk[] {
  const cellsOf = ({ lines }: Stream) =>
    new Set(lines.flatMap(({ start, length, isCell }) => (isCell ? [start, start + length] : [])));
  const cellsA = cellsOf(a);
  const cellsB = cellsOf(b);
  const sizeOf = ({ a0, a1, b0, b1 }: Hunk) => Math.max(a1 - a0, b1 - b0);
  const tidied: Hunk[] = [];
  for (const hunk of hunks) {
    const last = tidied.at(-1);
    const same = last ? hunk.b0 - last.b1 : 0;
    const isBroken = (cells: Set<number>, from: number) =>
      Array.from({ length: same + 1 }, (_, index) => from + index).some((at) => cells.has(at));
    if (
      last &&
      same >= 0 &&
      hunk.a0 - last.a1 === same &&
      a.letters.slice(last.a1, hunk.a0) === b.letters.slice(last.b1, hunk.b0) &&
      same <= Math.min(MAX_JOINED, sizeOf(last), sizeOf(hunk)) &&
      !isBroken(cellsA, last.a1) &&
      !isBroken(cellsB, last.b1)
    ) {
      last.a1 = hunk.a1;
      last.b1 = hunk.b1;
    } else tidied.push({ ...hunk });
  }
  return tidied;
}

/** Lines that a part of the stream covers. */
function linesIn({ lines }: Pick<Stream, "lines">, from: number, to: number): StreamLine[] {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const half = (low + high) >> 1;
    if (lines[half].start + lines[half].length <= from) low = half + 1;
    else high = half;
  }
  let end = low;
  while (end < lines.length && lines[end].start < to) end += 1;
  return lines.slice(low, end);
}

/** Several cells in a row are several changes, if each of them has one before. */
function splitCells(a: Stream, b: Stream, hunks: Hunk[]): Hunk[] {
  return hunks.flatMap((hunk) => {
    const { a0, a1, b0, b1 } = hunk;
    const old = linesIn(a, a0, a1);
    const next = linesIn(b, b0, b1);
    if (old.length !== next.length || next.length < 2) return [hunk];
    if (![...old, ...next].every(({ isCell }) => isCell)) return [hunk];
    return next.flatMap((line, index) => {
      const own = {
        a0: Math.max(a0, old[index].start),
        a1: Math.min(a1, old[index].start + old[index].length),
        b0: Math.max(b0, line.start),
        b1: Math.min(b1, line.start + line.length),
      };
      return refine(a, b, own);
    });
  });
}

interface Part {
  from: number;
  to: number;
}
interface Move {
  a: Part;
  b: Part;
}

/** Shorter texts repeat by chance. */
const MIN_MOVED = 16;
const SHINGLE = 8;

function findMoves(a: Stream, b: Stream, hunks: Hunk[]): Move[] {
  const moves: Move[] = [];
  const places = new Map<string, { at: number; hunk: Hunk }[]>();
  const whole = new Map<string, Hunk[]>();
  const add = <Value>(map: Map<string, Value[]>, key: string, value: Value) => {
    const list = map.get(key);
    if (!list) map.set(key, [value]);
    // Text that repeats a lot says nothing about its place.
    else if (list.length < 8) list.push(value);
  };
  for (const hunk of hunks) {
    add(whole, a.letters.slice(hunk.a0, hunk.a1), hunk);
    for (let at = hunk.a0; at + SHINGLE <= hunk.a1; at += 1) {
      if (a.isEdge[at]) add(places, a.letters.slice(at, at + SHINGLE), { at, hunk });
    }
  }
  const taken = new Uint8Array(a.letters.length);
  const isFree = ({ from, to }: Part) => !taken.subarray(from, to).includes(1);
  const take = (move: Move) => {
    moves.push(move);
    taken.fill(1, move.a.from, move.a.to);
  };
  for (const { b0, b1 } of hunks) {
    const text = b.letters.slice(b0, b1);
    const same = whole.get(text)?.find(({ a0, a1 }) => isFree({ from: a0, to: a1 }));
    if (same && text.length >= 4 && /\p{L}/u.test(text)) {
      take({ a: { from: same.a0, to: same.a1 }, b: { from: b0, to: b1 } });
      continue;
    }
    for (let at = b0; at + MIN_MOVED <= b1; at += 1) {
      if (!b.isEdge[at]) continue;
      let best: Move | undefined;
      for (const { at: from, hunk } of places.get(b.letters.slice(at, at + SHINGLE)) ?? []) {
        let length = SHINGLE;
        while (at + length < b1 && from + length < hunk.a1 && a.letters[from + length] === b.letters[at + length]) length += 1;
        while (length && !(a.isEdge[from + length] && b.isEdge[at + length])) length -= 1;
        const move = { a: { from, to: from + length }, b: { from: at, to: at + length } };
        if (length >= MIN_MOVED && length > (best ? best.b.to - best.b.from : 0) && isFree(move.a)) best = move;
      }
      if (!best) continue;
      take(best);
      at = best.b.to - 1;
    }
  }
  return moves;
}

function without({ from, to }: Part, parts: Part[]): Part[] {
  const left: Part[] = [];
  let at = from;
  for (const part of parts.filter((other) => other.from < to && other.to > from)) {
    if (part.from > at) left.push({ from: at, to: part.from });
    at = part.to;
  }
  if (at < to) left.push({ from: at, to });
  return left;
}

/** Changes on slides that moved, with the slide where they are now. */
function changesOnMoved(a: Stream, b: Stream, moves: Move[], deleted: Part[], added: Part[]): Hunk[] {
  const pageOf = (stream: Stream, { from, to }: Part) => linesIn(stream, from, to)[0].page;
  const slides = moves.filter((move) =>
    pageOf(a, move.a) !== pageOf(b, move.b) &&
    ((startsPage(a, move.a.from) && startsPage(b, move.b.from)) || (endsPage(a, move.a.to) && endsPage(b, move.b.to))));
  return deleted.flatMap((old) => {
    const onSlide = (move: Move) => pageOf(a, move.a) === pageOf(a, old);
    const above = slides.find((move) => move.a.to === old.from && onSlide(move));
    const below = slides.find((move) => move.a.from === old.to && onSlide(move));
    if (!above && !below) return [];
    const at = above ? above.b.to : below!.b.from;
    const next = added.find(({ from, to }) => (above ? from : to) === at) ?? { from: at, to: at };
    return [{ a0: old.from, a1: old.to, b0: next.from, b1: next.to }];
  });
}

/** What is left to tell when the moves are known. */
function withoutMoves(a: Stream, b: Stream, hunks: Hunk[], moves: Move[]): Hunk[] {
  if (!moves.length) return hunks;
  const inOrder = (parts: Part[]) => parts.sort((one, other) => one.from - other.from);
  const movedA = inOrder(moves.map((move) => move.a));
  const movedB = inOrder(moves.map((move) => move.b));
  const left = hunks.map(({ a0, a1, b0, b1 }) => ({
    deleted: without({ from: a0, to: a1 }, movedA),
    added: without({ from: b0, to: b1 }, movedB),
  }));
  const onMoved = changesOnMoved(a, b, moves, left.flatMap(({ deleted }) => deleted), left.flatMap(({ added }) => added));
  const rest = hunks.flatMap(({ a0, a1, b0, b1 }, at) => {
    const deleted = left[at].deleted.filter(({ from }) => !onMoved.some((hunk) => hunk.a0 === from));
    const added = left[at].added.filter(({ from }) => !onMoved.some((hunk) => hunk.b0 === from && hunk.b1 > from));
    return Array.from({ length: Math.max(deleted.length, added.length) }, (_, index) => {
      const old = deleted[index] ?? { from: a1, to: a1 };
      // What stood behind the text before the change is still behind it.
      const gap = index === 0 && old.from === a0 ? b0 : b1;
      const next = added[index] ?? { from: gap, to: gap };
      return { a0: old.from, a1: old.to, b0: next.from, b1: next.to };
    });
  });
  return [...rest, ...onMoved].sort((one, other) => one.b0 - other.b0 || one.a0 - other.a0)
    .flatMap((hunk) => refine(a, b, hunk));
}

function changeOf(a: Stream, b: Stream, { a0, a1, b0, b1 }: Hunk): Change {
  const old = a0 < a1 ? rawOf(a, { from: a0, to: a1 }) : undefined;
  if (b0 === b1) return { kind: "deleted", places: [gapFor(a, b, { from: a0, to: a1 }, b0)], old };
  const places = placesOf(b, { from: b0, to: b1 });
  return old === undefined ? { kind: "added", places } : { kind: "edited", places, old };
}

function moveOf(a: Stream, b: Stream, hunks: Hunk[], move: Move): Change[] {
  // Where the text would be if it had stayed.
  const { a0, b0, b1 } = hunks.find((hunk) => hunk.a0 <= move.a.from && hunk.a1 >= move.a.to)!;
  const before = move.a.from === a0 ? b0 : b1;
  if (isReflow(a, b, move, before)) return [];
  const [{ page: oldPage }] = linesIn(a, move.a.from, move.a.to);
  return [{ kind: "moved", places: placesOf(b, move.b), from: { ...gapFor(a, b, move.a, before), oldPage } }];
}

const startsLine = (stream: Stream, at: number) => linesIn(stream, at, at + 1)[0]?.start === at;

const endsPage = ({ lines, letters }: Stream, at: number) => {
  const [last] = linesIn({ lines }, at - 1, at);
  const [next] = linesIn({ lines }, at, at + 1);
  return at === letters.length || (last !== undefined && last.page !== next.page);
};
const startsPage = (stream: Stream, at: number) => at === 0 || endsPage(stream, at);

/**
 * A footnote stays at the end of its page while the text goes on to the next page. In one version,
 * a page ends between the two, in the other one after both. Between slides, a page ends in both.
 */
function isReflow(a: Stream, b: Stream, move: Move, before: number): boolean {
  // A slide, of which the rest may have changed.
  if (startsPage(a, move.a.from) && startsPage(b, move.b.from)) return false;
  const isUp = move.b.from < before;
  const jumped = isUp ? before - move.b.to : move.b.from - before;
  const inA = isUp ? [move.a.from - jumped, move.a.from, move.a.to] : [move.a.from, move.a.to, move.a.to + jumped];
  const inB = isUp ? [move.b.from, move.b.to, before] : [before, move.b.from, move.b.to];
  return endsPage(a, inA[1])
    ? endsPage(b, inB[2]) && !endsPage(b, inB[1])
    : endsPage(a, inA[2]) && endsPage(b, inB[1]);
}

const rawOf = ({ raw, rawAt }: Stream, { from, to }: Part) => raw.slice(rawAt[from], rawAt[to - 1] + 1);

function placesOf(stream: Stream, { from, to }: Part): Place[] {
  const places: Place[] = [];
  for (const line of linesIn(stream, from, to)) {
    const start = Math.max(from, line.start);
    const end = Math.min(to, line.start + line.length);
    const at = line.at + start - line.start;
    const text = stream.letters.slice(start, end);
    const last = places.at(-1);
    if (last && last.page === line.page && last.at + last.text.length === at) last.text += text;
    else places.push({ page: line.page, at, text });
  }
  return places;
}

/** The place between two letters where a part of the old version was. */
function gapFor(a: Stream, b: Stream, { from, to }: Part, at: number): Place {
  const [last] = at ? linesIn(b, at - 1, at) : [];
  const [next] = linesIn(b, at, at + 1);
  const isBelow = startsLine(a, from) && next?.start === at;
  // The end of a page and the start of the next one are the same place in the text.
  const endedPage = last?.page !== next?.page && endsPage(a, to) && !startsPage(a, from);
  if (next && (!last || (isBelow && !endedPage))) {
    return { page: next.page, at: next.at + at - next.start, text: "", isLineStart: true };
  }
  if (!last) return { page: 0, at: 0, text: "", isLineStart: true };
  return { page: last.page, at: last.at + at - last.start, text: "" };
}
