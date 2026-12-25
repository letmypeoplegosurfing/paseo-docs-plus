import assert from "node:assert/strict";
import { test } from "node:test";
import { compareSheets, FORMULA, type Rows, type SheetChange } from "../viewer/compare-sheets";

type Table = (string | number)[][];
const rowsOf = (table: Table, first = 1): Rows =>
  new Map(
    table.map((cells, row) => [
      row + first,
      new Map(cells.map((text, col): [number, string] => [col + 1, String(text)]).filter(([, text]) => text)),
    ]),
  );
const compare = (before: Table, after: Table) =>
  compareSheets(new Map([["표", rowsOf(before)]]), new Map([["표", rowsOf(after)]]));
const brief = (changes: SheetChange[]) =>
  changes.map(({ kind, row, col, rows, cols, old }) => [kind, `${row},${col} ${rows}x${cols}`, old ?? ""]);

const TABLE: Table = [
  ["지점", "수온", "산소", "비고"],
  ["통영", 24.8, 6.2, "양식장"],
  ["여수", 25.1, 6.8, "항구"],
  ["태안", 23.4, 7.1, "보정"],
  ["강릉", 21.9, 7.7, "동해"],
];
const edit = (change: (table: Table) => void) => {
  const table = TABLE.map((row) => [...row]);
  change(table);
  return table;
};

test("an edited cell keeps its old text", () => {
  assert.deepEqual(brief(compare(TABLE, edit((table) => { table[2][1] = 26; }))), [["edited", "3,2 1x1", "25.1"]]);
  assert.deepEqual(brief(compare(TABLE, edit((table) => { table[2][3] = ""; }))), [["deleted", "3,4 1x1", "항구"]]);
  assert.deepEqual(compare(TABLE, TABLE), []);
});

test("an inserted row does not mark the rows below it", () => {
  assert.deepEqual(brief(compare(TABLE, edit((table) => table.splice(2, 0, ["거제", 24, 6.5, ""])))), [["added", "3,1 1x4", ""]]);
});

test("a deleted row leaves its text at its old place", () => {
  assert.deepEqual(brief(compare(TABLE, edit((table) => table.splice(2, 1)))), [["deleted", "3,1 0x4", "여수\t25.1\t6.8\t항구"]]);
  assert.deepEqual(brief(compare(TABLE, edit((table) => table.splice(4, 1)))), [["deleted", "5,1 0x4", "강릉\t21.9\t7.7\t동해"]]);
});

test("a moved row is moved", () => {
  const [move, ...others] = compare(TABLE, edit((table) => table.splice(4, 0, ...table.splice(1, 1))));
  assert.deepEqual([move.kind, move.row, move.from, others], ["moved", 5, { row: 2 }, []]);
});

test("an inserted or deleted column marks only itself", () => {
  const added = compare(TABLE, edit((table) => table.forEach((row, index) => row.splice(1, 0, index ? `코드${index}` : "번호"))));
  assert.deepEqual(brief(added), [["added", "1,2 5x1", ""]]);
  const deleted = compare(TABLE, edit((table) => table.forEach((row) => row.splice(2, 1))));
  assert.deepEqual(brief(deleted), [["deleted", "1,3 5x0", "산소\n6.2\n6.8\n7.1\n7.7"]]);
});

test("a row and a cell can change at once", () => {
  const next = edit((table) => {
    table[4][2] = 8;
    table.splice(1, 0, ["새 지점", 20, 7, "신규"]);
  });
  assert.deepEqual(brief(compare(TABLE, next)), [["added", "2,1 1x4", ""], ["edited", "6,3 1x1", "7.7"]]);
});

test("another formula with the same result is a change", () => {
  const sheet = (formula: string) => new Map([["표", rowsOf([["합계", `10${FORMULA}${formula}`]])]]);
  assert.deepEqual(brief(compareSheets(sheet("SUM(A1:A3)"), sheet("SUM(A1:A4)"))), [["edited", "1,2 1x1", "10 (=SUM(A1:A3))"]]);
});

test("a renamed sheet is compared with itself, a new one is new", () => {
  const rows = rowsOf(TABLE);
  assert.deepEqual(compareSheets(new Map([["전", rows]]), new Map([["후", rows]])), []);
  assert.deepEqual(brief(compareSheets(new Map([["표", rows]]), new Map([["표", rows], ["추가", rows]]))), [["added", "1,1 5x4", ""]]);
});

test("large sheets take less than a few seconds", () => {
  const large = Array.from({ length: 40_000 }, (_, row) => Array.from({ length: 10 }, (_, col) => `${row}-${col}`));
  const next = large.map((row) => [...row]);
  next.splice(100, 0, ["새", "행"]);
  next[30_000][4] = "바뀜";
  const started = performance.now();
  assert.equal(compare(large, next).length, 2);
  // Everything is new.
  compare(large, large.map((row) => row.map((text) => `x${text}`)));
  assert.ok(performance.now() - started < 6000);
});

test("formulas that only follow their rows and columns have not changed", () => {
  const sheet = (count: number, skipped = 0) => {
    const rows: Rows = new Map();
    const numbers = Array.from({ length: count }, (_, index) => index + 1).filter((number) => number !== skipped);
    numbers.forEach((number, index) => {
      const row = index + 2;
      rows.set(row, new Map([[1, `사업 ${number}`], [2, "1"], [3, `1${FORMULA}B${row}*$F$1*예산!A${number}`]]));
    });
    const last = numbers.length + 1;
    rows.set(last + 2, new Map([[1, "합계"], [2, `=${FORMULA}SUM(B2:B${last})&"B2"`]]));
    return new Map([["예산", rows]]);
  };
  const [change, ...others] = compareSheets(sheet(12), sheet(12, 5));
  assert.equal(change.kind, "deleted");
  assert.deepEqual(others, []);
  const edited = sheet(12, 5);
  edited.get("예산")!.get(8)!.set(3, `1${FORMULA}B8*2`);
  assert.deepEqual(compareSheets(sheet(12), edited).map(({ kind, row }) => [kind, row]), [["deleted", 6], ["edited", 8]]);
});
