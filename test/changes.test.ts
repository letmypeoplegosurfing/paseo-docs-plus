import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { EditorState } from "prosemirror-state";
import { compareLines, type Edit, type Mark, mapMarks, marksOf, readLines, rebase, Series } from "../frame/changes";
import { lineInFile, linesOf, plainLine } from "../frame/markdown/lines";
import { parseMarkdown } from "../frame/markdown/parse";
import { Serializer } from "../frame/markdown/serialize";
import { compareText } from "../viewer/compare";
import { changeLines, randomFrom } from "./random";

const read = (text: string) => {
  const { doc, origins } = parseMarkdown(text);
  return { doc, lines: linesOf(doc, new Serializer(origins)) };
};
/** The kind of each change, the marked text and what was there before. "#" is a whole block. */
function changesOf(before: string, after: string) {
  const { doc, lines } = read(after);
  const found = compareLines(read(before).lines, lines);
  const marks = marksOf(found, lines);
  return found.map(({ kind, old }, index) => {
    const own = marks.filter((mark) => mark.change === index && (mark.kind === "added" || mark.kind === "moved"));
    return [kind, own.map(({ from, to, isBlock }) => (isBlock ? "#" : doc.textBetween(from, to, "/", "@"))).join("|"), old ?? ""];
  });
}
const plain = (text: string) => {
  let from = 0;
  return text.split("\n").map((line) => {
    const start = from;
    from += line.length + 1;
    return plainLine(line, start);
  });
};
const markedIn = (text: string, marks: readonly Mark[]) =>
  marks.filter(({ kind }) => kind === "added" || kind === "moved").map(({ from, to }) => text.slice(from, to));

test("changed words are marked in all kinds of blocks", () => {
  assert.deepEqual(changesOf("One big word.\n\n> quoted text\n", "One small word.\n\n> quoted words\n"), [
    ["edited", "small", "big"],
    ["edited", "words", "text"],
  ]);
  assert.deepEqual(changesOf("- a\n  - b c\n- d\n", "- a\n  - b x\n- d\n- e\n"), [["edited", "x", "c"], ["added", "e", ""]]);
  const table = "| a | b |\n|---|---|\n| one | two |\n";
  assert.deepEqual(changesOf(table, `${table.replace("one", "1")}| x | y |\n`), [["edited", "1", "one"], ["added", "x|y", ""]]);
  const cells = '<table>\n<tr><td colspan="2">wide cell</td></tr>\n<tr><td>x</td><td>y</td></tr>\n</table>\n';
  assert.deepEqual(changesOf(cells, cells.replace("wide", "broad").replace(">y<", ">z<")), [["edited", "broad", "wide"], ["edited", "z", "y"]]);
  assert.deepEqual(changesOf("```js\nlet a = 1;\nlet b = 2;\n```\n", "```js\nlet a = 1;\nlet b = 3;\n```\n"), [["edited", "3", "2"]]);
});

test("diagrams, formulas and pictures change as a whole", () => {
  assert.deepEqual(changesOf("```mermaid\ngraph TD\nA-->B\n```\n\n$$\nx^2\n$$\n", "```mermaid\ngraph TD\nA-->C\n```\n\n$$\nx^3\n$$\n"), [
    ["edited", "#", "graph TD\nA-->B"],
    ["edited", "#", "x^2"],
  ]);
  assert.deepEqual(changesOf("See ![a](one.png) here.\n", "See ![a](two.png) here.\n"), [["edited", "@", "![a](one.png)"]]);
  assert.deepEqual(changesOf("---\ntitle: a\n---\n\nText\n", "---\ntitle: b\n---\n\nText\n"), [["edited", "#", "title: a"]]);
});

test("another form of the same text is a change, too", () => {
  assert.deepEqual(changesOf("- [ ] one\n- [ ] two\n- [x] three\n", "- [x] one\n- [x] two\n- [x] three\n"), [["edited", "one|two", "- [ ] one\n- [ ] two"]]);
  assert.deepEqual(changesOf("A plain word here.\n", "A **plain** word here.\n"), [["edited", "plain", "A plain word here."]]);
  assert.deepEqual(changesOf("Go [there](a.md) now.\n", "Go [there](b.md) now.\n"), [["edited", "there", "Go [there](a.md) now."]]);
  assert.deepEqual(changesOf("# Title\n\nText\n", "## Title\n\nText\n"), [["edited", "Title", "# Title"]]);
  assert.deepEqual(changesOf("> [!NOTE]\n> Text\n", "> [!TIP]\n> Text\n"), [["edited", "Text", "> [!NOTE]\n> Text"]]);
  // In lines with other words, too.
  assert.deepEqual(changesOf("- [ ] write the text\n- [ ] send\n", "- [x] write the text, done\n- [ ] send\n- new\n"), [
    ["edited", "write the text, done", "- [ ] write the text"],
    ["added", ", done", ""],
    ["added", "new", ""],
  ]);
  assert.deepEqual(changesOf("Some **bold** words here.\n", "Some bold letters here.\n"), [
    ["edited", "bold", "Some **bold** words here."],
    ["edited", "letters", "words"],
  ]);
  // How something is written does not matter, only what it is.
  assert.deepEqual(changesOf("* a __b__\n* c\n\n1. x\n1. y\n", "- a **b**\n- c\n\n1. x\n2. y\n"), []);
  assert.deepEqual(changesOf("a line\nthat goes on\n", "a line that\ngoes on\n"), []);
});

test("in plain text, spaces count", () => {
  const [before, after] = ["if a:\n  b = 1\nend\n", "if a:\n    b = 1\nend\n"];
  const marks = marksOf(compareLines(plain(before), plain(after)), plain(after));
  assert.deepEqual(markedIn(after, marks), ["b = 1"]);
  const [found] = compareLines(plain("a  b c\n"), plain("a b c\n"));
  assert.deepEqual([found.ranges, found.old], [[{ at: 0, length: 2 }], "a  b"]);
});

test("moved paragraphs lead to their old place", () => {
  const long = "A paragraph that is long enough to be found again.";
  assert.deepEqual(changesOf(`${long}\n\nMiddle.\n\nEnd.\n`, `Middle.\n\nEnd.\n\n${long}\n`), [["moved", long, ""]]);
  const { lines } = read(`Middle.\n\nEnd.\n\n${long}\n`);
  const marks = marksOf(compareLines(read(`${long}\n\nMiddle.\n\nEnd.\n`).lines, lines), lines);
  assert.deepEqual(marks.find(({ kind }) => kind === "from"), { change: 0, kind: "from", from: 1, to: 1, isAfter: false, isAbove: true });
});

test("a word is one if the reader says so", () => {
  const [found] = compareText([[{ text: "a b-c", words: ["a", "b-c"] }]], [[{ text: "a b-d", words: ["a", "b-d"] }]]);
  assert.deepEqual([found.places[0].text, found.old], ["b-d", "b-c"]);
});

test("what the user wrote is not a change of others", () => {
  const cases: [base: string, last: string, mine: string, result: string][] = [
    ["a b c", "a X c", "a X c d", "a b c d"],
    ["a b c", "a X c", "a c", "a c"],
    ["a b c", "a c", "a c d", "a b c d"],
    ["a\nb\n", "a\nn\nb\n", "a\nb\n", "a\nb\n"],
    ["one\ntwo\n", "one\nTWO new\n", "zero\none\nTWO my new\n", "zero\none\ntwo my \n"],
  ];
  for (const [base, last, mine, result] of cases) assert.equal(rebase(base, last, mine), result);
  const series = new Series();
  assert.equal(series.baseOf("anything"), null);
  series.add("one two", "one 2", 0);
  assert.equal(series.baseOf("one 2 three"), "one two three");
  series.add("one 2 three", "1 2 three", 30_000);
  assert.equal(series.baseOf("1 2 three"), "one two three");
  // After a pause, only the new changes count.
  series.add("1 2 three", "1 2 3", 200_000);
  assert.equal(series.baseOf("1 2 3"), "1 2 three");
});

test("whoever writes what, the base has only the changes of the user", () => {
  const start = "Eins zwei drei.\n\n- vier\n- fünf\n\nsechs sieben acht\nneun zehn\n";
  for (let seed = 1; seed <= 300; seed += 1) {
    const random = randomFrom(seed * 7919);
    let base = start;
    let last = start;
    for (let round = 0; round < 4; round += 1) {
      const mine = changeLines(last, random);
      if (round === 0) assert.equal(rebase(base, last, mine), mine);
      base = rebase(base, last, mine);
      const next = changeLines(mine, random);
      assert.equal(rebase(base, next, next), base);
      last = next;
      if (random(3) === 0) assert.equal(rebase(base, last, base), base);
    }
  }
});

test("marks follow the text, and never grow", () => {
  const text = "one two three four five six seven";
  const marks: Mark[] = [
    { change: 0, kind: "added", from: 4, to: 13 },
    { change: 0, kind: "old", from: 4, to: 4 },
    { change: 1, kind: "added", from: 19, to: 23 },
  ];
  const apply = (from: number, to: number, insert: string, given = marks) => {
    const next = text.slice(0, from) + insert + text.slice(to);
    const { marks: mapped } = mapMarks(given, [{ from, to, newFrom: from, newTo: from + insert.length }]);
    return markedIn(next, mapped);
  };
  assert.deepEqual(apply(0, 0, "zero "), ["two three", "five"]);
  assert.deepEqual(apply(4, 4, "x"), ["two three", "five"]);
  assert.deepEqual(apply(13, 13, "x"), ["two three", "five"]);
  assert.deepEqual(apply(7, 7, " and"), ["two", " three", "five"]);
  assert.deepEqual(apply(6, 20, "-"), ["tw", "ive"]);
  assert.deepEqual(apply(0, 33, ""), []);
  assert.deepEqual(mapMarks([{ change: 0, kind: "added", from: 0, to: 9, isBlock: true }], [{ from: 3, to: 3, newFrom: 3, newTo: 4 }]).marks, []);
  for (let seed = 1; seed <= 500; seed += 1) {
    const random = randomFrom(seed * 104729);
    let now = text;
    let kept = marks;
    for (let round = 0; round < 6; round += 1) {
      const edits: Edit[] = [];
      let next = "";
      let at = 0;
      while (at < now.length && random(3)) {
        const from = at + random(now.length - at + 1);
        const to = Math.min(now.length, from + random(4));
        next += now.slice(at, from);
        const insert = "#".repeat(random(3));
        edits.push({ from, to, newFrom: next.length, newTo: next.length + insert.length });
        next += insert;
        at = to + 1;
        next += now.slice(to, at);
      }
      next += now.slice(at);
      now = next;
      ({ marks: kept } = mapMarks(kept, edits));
      const found = markedIn(now, kept);
      assert.ok(!found.join("").includes("#") && found.every(Boolean), `${seed}: ${now} ${found}`);
      assert.ok(found.every((part) => "two three|five".includes(part)), `${seed}: ${now} ${found}`);
    }
  }
});

const folder = join(process.env.DOCS_PLUS_ROOT ?? "", "test/corpus");
const files = readdirSync(folder)
  .filter((name) => name.endsWith(".md"))
  .map((name) => ({ name, text: readFileSync(join(folder, name), "utf8").replace(/\r\n?/g, "\n").replace(/^\ufeff/, "") }));

test("every mark is inside the text it belongs to", () => {
  for (const { name, text } of files) {
    assert.deepEqual(changesOf(text, text), [], name);
    const random = randomFrom(name.length * 31);
    let before = text;
    for (let round = 0; round < 15; round += 1) {
      const after = changeLines(before, random);
      const { doc, lines } = read(after);
      for (const { from, to, isBlock, kind } of marksOf(compareLines(read(before).lines, lines), lines)) {
        const isOk = isBlock ? doc.nodeAt(from)?.nodeSize === to - from : doc.resolve(from).parent.isTextblock && doc.resolve(from).sameParent(doc.resolve(to));
        // A document without letters has no other place.
        if (!lines.some(({ text: own }) => own.trim())) continue;
        assert.ok(isOk && (kind === "old" || kind === "from" || from < to), `${name}, round ${round}: ${from}-${to}`);
      }
      before = after;
    }
  }
});

test("notes tell the line in the file", () => {
  let count = 0;
  for (const { name, text } of files) {
    const { doc, origins } = parseMarkdown(text);
    const serializer = new Serializer(origins);
    const state = EditorState.create({ doc });
    const rows = text.split("\n");
    const lineOf = (place: number, to = place, isEnd = false) => lineInFile(state, serializer, text, { from: place, to }, isEnd);
    doc.descendants((node, at) => {
      if (node.isBlock && node.isAtom) {
        const source = serializer.sourceOf(node).split("\n");
        const first = lineOf(at, at + node.nodeSize);
        assert.ok(rows[first - 1].includes(source[0]), `${name}: ${source[0]} is not in line ${first}`);
        assert.equal(lineOf(at, at + node.nodeSize, true), first + source.length - 1);
      }
      for (const [word] of node.text?.matchAll(/[\p{L}\p{N}]{4,}/gu) ?? []) {
        if (text.split(word).length !== 2) continue;
        const place = at + (node.text ?? "").indexOf(word) + 1;
        const wanted = text.slice(0, text.indexOf(word)).split("\n").length;
        assert.equal(lineOf(place), wanted, `${name}: ${word}`);
        count += 1;
      }
    });
    assert.equal(serializer.serialize(state.doc), text);
  }
  assert.ok(count > 100, String(count));
});

test("a quote is read line by line", () => {
  const { lines } = read("First **bold** line.\n\n- item $x$ end\n");
  assert.deepEqual(readLines(lines, 7, 200)?.texts, ["bold line.", "item $x$ end"]);
  assert.equal(readLines(lines, 0, 0), null);
});
