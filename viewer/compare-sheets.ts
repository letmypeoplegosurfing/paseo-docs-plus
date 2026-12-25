import { align, type Hunk } from "./align";

/** Texts of cells by row and column. A formula follows its result after `FORMULA`. */
export type Rows = Map<number, Map<number, string>>;
export const FORMULA = "\u0001";

export interface SheetChange {
  kind: "added" | "edited" | "deleted" | "moved";
  /** The name of the sheet in the new version. */
  sheet: string;
  /** Deleted rows and columns were before this one, and have no size. */
  row: number;
  col: number;
  rows: number;
  cols: number;
  /** The text before. Its cells are apart by tabs and line breaks. */
  old?: string;
  /** Where moved rows were. */
  from?: { row: number };
}

export function compareSheets(before: Map<string, Rows>, after: Map<string, Rows>): SheetChange[] {
  const removed = [...before.keys()].filter((name) => !after.has(name));
  const added = [...after.keys()].filter((name) => !before.has(name));
  return [...after].flatMap(([name, rows]) => {
    // A sheet with a new name takes the place of the one that is gone.
    const old = before.get(name) ?? (removed.length === added.length ? before.get(removed[added.indexOf(name)]) : undefined);
    return compareRows(name, old ?? new Map(), rows);
  });
}

/** The cells of a row as a list. Columns only one version has are left out. */
const keyOf = (cells: Map<number, string>, row: number, columns: number[]) =>
  columns.map((column) => relative(cells.get(column) ?? "", row, column)).join("\u0002");
const readable = (cells: Map<number, string>) =>
  [...cells].sort(([one], [other]) => one - other).map(([, text]) => shownText(text)).join("\t");
/** The result of a cell with its formula. */
export const shownText = (text: string) => {
  const [result, formula] = text.split(FORMULA);
  if (formula === undefined) return result;
  return result ? `${result} (=${formula})` : `=${formula}`;
};

// References in quotes are text, and those behind a "!" belong to another sheet.
const REFERENCE = /"[^"]*"|(?<![\w!.$])(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?![\w(!.])/g;
const numberOf = (letters: string) => [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
/** Changes the places in a formula. Programs do so when rows or columns are added or deleted. */
const withPlaces = (text: string, change: (row: number, col: number, isFixed: [boolean, boolean]) => string) => {
  const at = text.indexOf(FORMULA);
  if (at < 0) return text;
  return text.slice(0, at + 1) + text.slice(at + 1).replace(REFERENCE, (reference, dollar, letters, otherDollar, row) =>
    letters ? change(Number(row), numberOf(letters), [Boolean(otherDollar), Boolean(dollar)]) : reference);
};
/** Says how far away the places are, so a formula is the same after its row moved. */
const relative = (text: string, row: number, col: number) =>
  withPlaces(text, (toRow, toCol, [isRowFixed, isColFixed]) =>
    `R${isRowFixed ? toRow : `[${toRow - row}]`}C${isColFixed ? toCol : `[${toCol - col}]`}`);

function compareRows(sheet: string, before: Rows, after: Rows): SheetChange[] {
  const columns = matchColumns(before, after);
  const oldRows = [...before.keys()].sort((one, other) => one - other);
  const newRows = [...after.keys()].sort((one, other) => one - other);
  const oldKeys = oldRows.map((row) => keyOf(before.get(row)!, row, columns.pairs.map(([old]) => old)));
  const newKeys = newRows.map((row) => keyOf(after.get(row)!, row, columns.pairs.map(([, next]) => next)));
  const lastColumn = [...after.values()].reduce((last, cells) => Math.max(last, ...cells.keys()), 1);
  const lastRow = newRows.at(-1) ?? 1;

  const changes: SheetChange[] = [];
  const width = { col: 1, cols: lastColumn };
  const hunks = align(oldKeys, newKeys).flatMap((hunk) => pairRows(hunk, oldRows, newRows, before, after, columns.pairs));
  const moved = findMovedRows(hunks, oldKeys, newKeys);
  const newRowOf = matchRows(hunks, oldRows, newRows);
  for (const { a, b, length } of moved) {
    for (let index = 0; index < length; index += 1) newRowOf.set(oldRows[a + index], newRows[b + index]);
  }
  const newColumnOf = new Map(columns.pairs);
  const placed = (text: string) => withPlaces(text, (row, col) => `R${newRowOf.get(row)}C${newColumnOf.get(col)}`);
  const plain = (text: string) => withPlaces(text, (row, col) => `R${row}C${col}`);
  const isMoved = new Set(moved.flatMap(({ a, length }) => Array.from({ length }, (_, index) => a + index)));
  const isPlaced = new Set(moved.flatMap(({ b, length }) => Array.from({ length }, (_, index) => b + index)));

  for (const { a, b, length } of moved) {
    const rows = newRows[b + length - 1] - newRows[b] + 1;
    changes.push({ kind: "moved", sheet, row: newRows[b], rows, ...width, from: { row: oldRows[a] } });
  }
  for (const { a0, a1, b0, b1 } of hunks) {
    if (a1 - a0 === 1 && b1 - b0 === 1) {
      const row = newRows[b0];
      const old = before.get(oldRows[a0])!;
      const next = after.get(row)!;
      for (const [from, col] of columns.pairs) {
        const [one, other] = [old.get(from) ?? "", next.get(col) ?? ""];
        if (relative(one, oldRows[a0], from) === relative(other, row, col) || placed(one) === plain(other)) continue;
        const kind = !one ? "added" : other ? "edited" : "deleted";
        // An emptied cell is still there and gets a mark.
        changes.push({ kind, sheet, row, col, rows: 1, cols: 1, ...(one ? { old: shownText(one) } : {}) });
      }
      continue;
    }
    for (const [from, to] of runs(b0, b1, isPlaced)) {
      changes.push({ kind: "added", sheet, row: newRows[from], rows: newRows[to - 1] - newRows[from] + 1, ...width });
    }
    for (const [from, to] of runs(a0, a1, isMoved)) {
      const old = oldRows.slice(from, to).map((row) => readable(before.get(row)!)).join("\n");
      // Rows below others are named by those, because the sheet can end here.
      const row = newRows[b1] ?? lastRow + 1;
      changes.push({ kind: "deleted", sheet, row, rows: 0, ...width, old });
    }
  }
  for (const col of columns.added) changes.push({ kind: "added", sheet, row: 1, rows: lastRow, col, cols: 1 });
  for (const { old, col } of columns.deleted) {
    const texts = oldRows.map((row) => before.get(row)!.get(old)).filter((text) => text !== undefined);
    changes.push({ kind: "deleted", sheet, row: 1, rows: lastRow, col, cols: 0, old: texts.map(shownText).join("\n") });
  }
  return changes.sort((one, other) => one.row - other.row || one.col - other.col);
}

/** Where the rows are now. */
function matchRows(hunks: Hunk[], oldRows: number[], newRows: number[]): Map<number, number> {
  const matched = new Map<number, number>();
  let at = { a: 0, b: 0 };
  for (const { a0, a1, b0, b1 } of [...hunks, { a0: oldRows.length, a1: 0, b0: newRows.length, b1: 0 }]) {
    for (let index = 0; at.a + index < a0; index += 1) matched.set(oldRows[at.a + index], newRows[at.b + index]);
    if (a1 - a0 === 1 && b1 - b0 === 1) matched.set(oldRows[a0], newRows[b0]);
    at = { a: a1, b: b1 };
  }
  return matched;
}

/** Parts of a range without the given items. */
function runs(from: number, to: number, without: Set<number>): [from: number, to: number][] {
  const found: [number, number][] = [];
  for (let at = from; at < to; at += 1) {
    if (without.has(at)) continue;
    const last = found.at(-1);
    if (last?.[1] === at) last[1] = at + 1;
    else found.push([at, at + 1]);
  }
  return found;
}

/** Rows that differ but share half of their cells are the same row with a change. */
function pairRows(hunk: Hunk, oldRows: number[], newRows: number[], before: Rows, after: Rows, columns: [number, number][]): Hunk[] {
  const { a0, a1, b0, b1 } = hunk;
  if (a0 === a1 || b0 === b1 || a1 - a0 + b1 - b0 === 2) return [hunk];
  const isAlike = (a: number, b: number) => {
    const old = before.get(oldRows[a])!;
    const next = after.get(newRows[b])!;
    let same = 0;
    let filled = 0;
    for (const [from, to] of columns) {
      const [one, other] = [old.get(from), next.get(to)];
      if (one === undefined && other === undefined) continue;
      filled += 1;
      if (one === other) same += 1;
    }
    return same * 2 >= filled;
  };
  const isEven = a1 - a0 === b1 - b0;
  const hunks: Hunk[] = [];
  let at = { a: a0, b: b0 };
  for (let b = b0; b < b1; b += 1) {
    // Far apart rows are seldom the same, and looking at all of them takes long.
    const range = Array.from({ length: Math.min(a1 - at.a, 50) }, (_, index) => at.a + index);
    const a = isEven ? a0 + b - b0 : range.find((old) => isAlike(old, b));
    if (a === undefined || a < at.a || (isEven && !isAlike(a, b) && a1 - a0 > 3)) continue;
    if (at.a < a || at.b < b) hunks.push({ a0: at.a, a1: a, b0: at.b, b1: b });
    hunks.push({ a0: a, a1: a + 1, b0: b, b1: b + 1 });
    at = { a: a + 1, b: b + 1 };
  }
  if (at.a < a1 || at.b < b1) hunks.push({ a0: at.a, a1, b0: at.b, b1 });
  return hunks;
}

function findMovedRows(hunks: Hunk[], oldKeys: string[], newKeys: string[]) {
  const isSingle = ({ a0, a1, b0, b1 }: Hunk) => a1 - a0 === 1 && b1 - b0 === 1;
  const places = new Map<string, number[]>();
  for (const hunk of hunks) {
    if (isSingle(hunk)) continue;
    for (let a = hunk.a0; a < hunk.a1; a += 1) places.set(oldKeys[a], [...(places.get(oldKeys[a]) ?? []), a]);
  }
  const moved: { a: number; b: number; length: number }[] = [];
  for (const hunk of hunks) {
    if (isSingle(hunk)) continue;
    for (let b = hunk.b0; b < hunk.b1; b += 1) {
      const a = places.get(newKeys[b])?.shift();
      if (a === undefined) continue;
      const last = moved.at(-1);
      if (last && last.a + last.length === a && last.b + last.length === b) last.length += 1;
      else moved.push({ a, b, length: 1 });
    }
  }
  return moved;
}

/** An inserted column moves the others. Columns are the same if most of their texts are. */
const MAX_COLUMNS = 200;
const MAX_SAMPLED = 1000;
function matchColumns(before: Rows, after: Rows) {
  const textsOf = (rows: Rows) => {
    const columns = new Map<number, string[]>();
    for (const [index, cells] of [...rows.values()].entries()) {
      for (const [column, text] of cells) {
        const texts = columns.get(column) ?? [];
        columns.set(column, texts);
        if (index < MAX_SAMPLED) texts.push(text);
      }
    }
    return columns;
  };
  const old = textsOf(before);
  const next = textsOf(after);
  const all = [...new Set([...old.keys(), ...next.keys()])].sort((one, other) => one - other);
  const unchanged = { pairs: all.map((column): [number, number] => [column, column]), added: [], deleted: [] };
  if (old.size === next.size || !old.size || !next.size || all.length > MAX_COLUMNS) return unchanged;

  const likeness = (one: string[], other: string[]) => {
    const counts = new Map<string, number>();
    for (const text of one) counts.set(text, (counts.get(text) ?? 0) + 1);
    let same = 0;
    for (const text of other) {
      const count = counts.get(text) ?? 0;
      if (!count) continue;
      counts.set(text, count - 1);
      same += 1;
    }
    return same / Math.max(one.length, other.length, 1);
  };
  // The pairs in order that are most alike.
  const olds = [...old.keys()].sort((one, other) => one - other);
  const nexts = [...next.keys()].sort((one, other) => one - other);
  const best = Array.from({ length: olds.length + 1 }, () => new Float64Array(nexts.length + 1));
  const alike = olds.map((one) => nexts.map((other) => likeness(old.get(one)!, next.get(other)!)));
  for (let a = olds.length - 1; a >= 0; a -= 1) {
    for (let b = nexts.length - 1; b >= 0; b -= 1) {
      const pair = alike[a][b] >= 0.4 ? alike[a][b] + best[a + 1][b + 1] : 0;
      best[a][b] = Math.max(pair, best[a + 1][b], best[a][b + 1]);
    }
  }
  const pairs: [number, number][] = [];
  const added: number[] = [];
  const deleted: { old: number; col: number }[] = [];
  let a = 0;
  let b = 0;
  while (a < olds.length || b < nexts.length) {
    const isPair = a < olds.length && b < nexts.length && alike[a][b] >= 0.4
      && best[a][b] === alike[a][b] + best[a + 1][b + 1];
    if (isPair) pairs.push([olds[a++], nexts[b++]]);
    else if (b >= nexts.length || (a < olds.length && best[a][b] === best[a + 1][b])) {
      deleted.push({ old: olds[a++], col: nexts[b] ?? (nexts.at(-1) ?? 0) + 1 });
    } else added.push(nexts[b++]);
  }
  // Without likeness, the places say more.
  return pairs.length ? { pairs, added, deleted } : unchanged;
}
