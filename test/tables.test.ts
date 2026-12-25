import assert from "node:assert/strict";
import { test } from "node:test";
import type { Node } from "prosemirror-model";
import { type Command, EditorState, TextSelection } from "prosemirror-state";
import { CellSelection, TableMap } from "prosemirror-tables";
import { backspace, enter, stayInCell, turnInto } from "../frame/editor/commands";
import { sliceToText } from "../frame/editor/clipboard";
import { around, gridOf } from "../frame/editor/grid";
import { findIn } from "../frame/editor/find";
import {
  addLine,
  alignColumn,
  cellPlace,
  deleteLine,
  enterCell,
  mergeCells,
  nextCell,
  regularTables,
  shiftLine,
  splitCell,
  toggleHeader,
} from "../frame/editor/table";
import { compareLines, marksOf } from "../frame/changes";
import { updateTo } from "../frame/markdown/align";
import { linesOf } from "../frame/markdown/lines";
import { isSame } from "../frame/markdown/compare";
import { parseMarkdown } from "../frame/markdown/parse";
import { Serializer } from "../frame/markdown/serialize";

const PIPES = "| a | b | c |\n|---|:-:|---|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n";

function find(doc: Node, text: string): number {
  let found = -1;
  doc.descendants((node, position) => {
    if (found < 0 && node.isTextblock && node.textContent === text) found = position + 1 + text.length;
  });
  assert.ok(found >= 0, `${text} in ${doc}`);
  return found;
}

type Place = NonNullable<ReturnType<typeof cellPlace>>;
type Step = (state: EditorState) => Command;

const at = (text: string, make: (place: Place) => Command): Step => (state) => {
  const place = cellPlace(state, find(state.doc, text));
  assert.ok(place);
  return make(place);
};
const merge = (first: string, last: string) =>
  at(first, (place) => (state, dispatch) => {
    const end = cellPlace(state, find(state.doc, last)) as Place;
    const { top, left } = place;
    return mergeCells({ ...place, top, left, bottom: end.bottom, right: end.right })(state, dispatch);
  });
const into = (text: string): Step => () => (state, dispatch) => {
  dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, find(state.doc, text))));
  return true;
};
const type = (text: string): Step => () => (state, dispatch) => (dispatch?.(state.tr.insertText(text)), true);
const go = (command: Command): Step => () => command;

function run(markdown: string, ...steps: Step[]): string {
  const { doc, origins } = parseMarkdown(markdown);
  let state = EditorState.create({ doc, plugins: [regularTables] });
  for (const step of steps) {
    assert.ok(step(state)(state, (tr) => (state = state.apply(tr))));
    state.doc.check();
    state.doc.descendants((node) => {
      if (node.type.name === "table") assert.equal(TableMap.get(node).problems, null);
    });
  }
  const text = new Serializer(origins).serialize(state.doc);
  const read = parseMarkdown(text);
  assert.ok(isSame(read.doc, state.doc), `${text}\n${state.doc}\n${read.doc}`);
  return text;
}

const row = (kind: string, ...cells: string[]) => `<tr>\n${cells.map((cell) => (cell.startsWith("<") ? cell : `<${kind}>${cell}</${kind}>`)).join("\n")}\n</tr>`;
const table = (...rows: string[]) => `<table>\n<thead>\n${rows[0]}\n</thead>\n<tbody>\n${rows.slice(1).join("\n")}\n</tbody>\n</table>\n`;

const cases: [string, string, Step[], string][] = [
  [
    "merged cells need HTML, and keep all content",
    PIPES,
    [merge("1", "5")],
    table(
      row("th", "a", '<th align="center">b</th>', "c"),
      row("td", '<td colspan="2" rowspan="2"><p>1</p><p>2</p><p>4</p><p>5</p></td>', "3"),
      row("td", "6"),
    ),
  ],
  ["merged headers", PIPES, [merge("a", "b")], table(row("th", '<th colspan="2"><p>a</p><p>b</p></th>', "c"), row("td", "1", '<td align="center">2</td>', "3"), row("td", "4", '<td align="center">5</td>', "6"))],
  ["empty cells add nothing", "| a |  |\n|---|---|\n| 1 | 2 |\n", [merge("a", "a"), at("a", (place) => mergeCells({ ...place, right: 2 }))], table(row("th", '<th colspan="2">a</th>'), row("td", "1", "2"))],
  ["without merged cells, it is a table with pipes again", "| a | b |\n|---|---|\n| 1 |  |\n", [at("1", (place) => mergeCells({ ...place, right: 2 })), at("1", splitCell)], "| a | b |\n|---|---|\n| 1 |  |\n"],
  ["a row above the header becomes the header", PIPES, [at("a", (place) => addLine(place, "row", 0)), type("x")], "| x |  |  |\n|---|:-:|---|\n| a | b | c |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n"],
  ["a column", PIPES, [at("b", (place) => addLine(place, "column", 1)), type("x")], "| a | x | b | c |\n| --- | --- | :-: | --- |\n| 1 |  | 2 | 3 |\n| 4 |  | 5 | 6 |\n"],
  ["a column moves with its side", PIPES, [at("b", (place) => shiftLine(place, "column", 1, 0))], "| b | a | c |\n| :-: | --- | --- |\n| 2 | 1 | 3 |\n| 5 | 4 | 6 |\n"],
  ["a row moves with its source", PIPES, [at("4", (place) => shiftLine(place, "row", 2, 1))], "| a | b | c |\n|---|:-:|---|\n| 4 | 5 | 6 |\n| 1 | 2 | 3 |\n"],
  ["the last row and the last column", "| a |\n|---|\n", [at("a", (place) => deleteLine(place, "column", 0))], ""],
  ["a header column needs HTML", PIPES, [at("a", (place) => toggleHeader(place, "column"))], table(row("th", "a", '<th align="center">b</th>', "c"), row("td", "<th>1</th>", '<td align="center">2</td>', "3"), row("td", "<th>4</th>", '<td align="center">5</td>', "6"))],
  ["and pipes when it is switched off", PIPES, [at("a", (place) => toggleHeader(place, "column")), at("5", (place) => toggleHeader(place, "column"))], PIPES],
  ["a list in a cell", "| a |\n|---|\n| 1 |\n", [into("1"), go(turnInto("bullet")), go(enter), type("2"), go(enter), go(enter), type("3")], table(row("th", "a"), row("td", "<td><ul><li>1</li><li>2</li></ul><p>3</p></td>"))],
];
for (const [name, before, steps, after] of cases) test(name, () => assert.equal(run(before, ...steps), after));

const HTML = `<table>
  <thead><tr><th rowspan="2">항목</th><th colspan="2">연도</th></tr>
         <tr><th>상</th><th>하</th></tr></thead>
  <tbody>
    <tr>  <td>x</td><td>1</td><td>2</td></tr>
    <tr>  <td>y</td><td colspan=2>3</td></tr>
  </tbody>
</table>
`;

test("only the cell that was edited changes in the source of a table", () => {
  assert.equal(run(HTML, into("3"), type("!")), HTML.replace(">3<", ">3!<"));
  assert.equal(run(HTML, into("항목"), type(" & <b>")), HTML.replace("항목", "항목 &amp; &lt;b&gt;"));
});

test("rows go in and out between the ones that stay as they are", () => {
  const line = '    <tr>  <td>x</td><td>1</td><td>2</td></tr>\n';
  assert.equal(run(HTML, at("x", (place) => deleteLine(place, "row", 2))), HTML.replace(line, ""));
  assert.equal(run(HTML, at("y", (place) => addLine(place, "row", 3)), type("z")), HTML.replace(line, `${line}    <tr>\n<td>z</td>\n<td></td>\n<td></td>\n</tr>\n`));
  assert.equal(run(HTML, at("y", (place) => shiftLine(place, "row", 3, 2))), HTML.replace(line, "").replace("</tr>\n  </tbody>", `</tr>\n${line.trimEnd()}\n  </tbody>`));
});

test("merged cells grow and shrink with the rows and columns in them", () => {
  const shape = (...steps: Step[]) => {
    const { doc } = parseMarkdown(run(HTML, ...steps));
    return gridOf(doc.child(0)).cells.map(({ node, top, left, rowspan, colspan }) => `${node.textContent}${top}${left}${rowspan}${colspan}`).join(" ");
  };
  assert.equal(shape(), "항목0021 연도0112 상1111 하1211 x2011 12111 22211 y3011 33112");
  assert.equal(shape(at("상", (place) => addLine(place, "column", 2))), "항목0021 연도0113 상1111 1211 하1311 x2011 12111 2211 22311 y3011 33113");
  assert.equal(shape(at("상", (place) => addLine(place, "row", 1))), "항목0031 연도0112 1111 1211 상2111 하2211 x3011 13111 23211 y4011 34112");
  assert.equal(shape(at("상", (place) => deleteLine(place, "column", 1))), "항목0021 연도0111 하1111 x2011 22111 y3011 33111");
  assert.equal(shape(at("항목", (place) => deleteLine(place, "row", 0))), "항목0011 상0111 하0211 x1011 11111 21211 y2011 32112");
  // The two rows of the header stay together, and so do the columns below the merged one.
  assert.equal(shape(at("항목", (place) => shiftLine(place, "row", 0, 3))), "x0011 10111 20211 항목1021 연도1112 상2111 하2211 y3011 33112");
  assert.equal(shape(at("상", (place) => shiftLine(place, "column", 1, 0))), "연도0012 항목0221 상1011 하1111 12011 22111 x2211 33012 y3211");
  assert.equal(shape(at("항목", splitCell)), "항목0011 연도0112 1011 상1111 하1211 x2011 12111 22211 y3011 33112");
});

test("a selection takes in the merged cells that it touches", () => {
  const grid = gridOf(parseMarkdown(HTML).doc.child(0));
  assert.deepEqual(around(grid, { top: 1, bottom: 2, left: 0, right: 2 }), { top: 0, bottom: 2, left: 0, right: 3 });
});

test("headers of HTML tables stay what they are", () => {
  const grouped = "<table>\n<tr><td>a</td><td>b</td></tr>\n<tr><th colspan=\"2\">group</th></tr>\n</table>\n";
  assert.equal(run(grouped, into("a"), type("!")), grouped.replace("a<", "a!<"));
  assert.equal(run(grouped, at("a", (place) => addLine(place, "row", 1)), type("c")), grouped.replace("\n<tr><th", "\n<tr>\n<td>c</td>\n<td></td>\n</tr>\n<tr><th"));
});

test("Tab and Enter go from cell to cell, also past merged ones", () => {
  const { doc } = parseMarkdown(HTML);
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, find(doc, "항목")) });
  const press = (command: Command) => {
    command(state, (tr) => (state = state.apply(tr)));
    return state.selection.$from.parent.textContent;
  };
  const tab = nextCell(1, () => false);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(() => press(tab)), ["연도", "상", "하", "x", "1", "2", "y", "3"]);
  assert.equal(press(tab), "");
  assert.equal(state.doc.child(0).childCount, 5);
  assert.equal(press(nextCell(-1, () => false)), "3");
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, find(state.doc, "항목"))));
  assert.deepEqual([1, 2].map(() => press(enterCell)), ["x", "y"]);
});

test("the edges of a cell hold", () => {
  const { doc } = parseMarkdown(PIPES);
  const start = EditorState.create({ doc, selection: TextSelection.create(doc, find(doc, "2") - 1) });
  let isChanged = false;
  assert.ok(backspace(start, () => (isChanged = true)));
  assert.ok(stayInCell(EditorState.create({ doc, selection: TextSelection.create(doc, find(doc, "2")) })));
  assert.ok(!isChanged);
});

test("cells are copied with tabs between them, and found by their text", () => {
  const { doc } = parseMarkdown(HTML);
  const from = find(doc, "항목") - 4;
  const to = find(doc, "2") - 3;
  assert.equal(sliceToText(CellSelection.create(doc, from, to).content()), "항목\t연도\t\n\t상\t하\nx\t1\t2");
  assert.equal(findIn(doc, "하").length, 1);
});

test("a change from outside marks the words in the cells", () => {
  const { doc, origins } = parseMarkdown(HTML);
  const cases: [string, string[]][] = [
    [HTML.replace(">2<", ">9<"), ["9"]],
    [HTML.replace("    <tr>  <td>x", "    <tr><td>n</td><td>e</td><td>w</td></tr>\n    <tr>  <td>x"), ["n", "e", "w"]],
    [HTML.replace(/ {4}<tr> {2}<td>x.*\n/, ""), []],
    [HTML.replace("상", "위").replace(">3<", ">4<"), ["위", "4"]],
  ];
  for (const [next, changed] of cases) {
    const cursor = find(doc, "항목");
    const { tr } = EditorState.create({ doc, selection: TextSelection.create(doc, cursor) });
    const update = updateTo(tr, new Serializer(origins), parseMarkdown(next));
    assert.equal(new Serializer(update.origins).serialize(tr.doc), next);
    const lines = linesOf(tr.doc, new Serializer(update.origins));
    const marks = marksOf(compareLines(linesOf(doc, new Serializer(origins)), lines), lines);
    assert.deepEqual(marks.filter(({ kind }) => kind === "added").map(({ from, to }) => tr.doc.textBetween(from, to)), changed);
    assert.equal(tr.selection.from, cursor);
    // The table still has its source for the next edit.
    tr.insertText("!", cursor);
    assert.equal(new Serializer(update.origins).serialize(tr.doc), next.replace("항목", "항목!"));
  }
});

test("a column has one side in Markdown, and each cell its own in HTML", () => {
  assert.equal(run(PIPES, at("1", (place) => alignColumn(place, 0, "right"))), PIPES.replace("|---|:", "| --: | :").replace(":-:|---|", ":-: | --- |"));
  assert.match(run(HTML, at("1", (place) => alignColumn(place, 1, "right"))), /<th align="right">상<\/th><th>하/);
});
