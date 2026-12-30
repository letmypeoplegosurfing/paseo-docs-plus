import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Node } from "prosemirror-model";
import { EditorState, type Transaction } from "prosemirror-state";
import { isSame } from "../frame/markdown/compare";
import { followText } from "../frame/markdown/links";
import { mergeLines, resolve } from "../frame/markdown/merge";
import { parseMarkdown } from "../frame/markdown/parse";
import { schema } from "../frame/markdown/schema";
import { Serializer } from "../frame/markdown/serialize";
import { decodeText, encodeText } from "../frame/text-file";

const corpus = join(process.env.DOCS_PLUS_ROOT ?? "", "test/corpus");

function edit(markdown: string, change: (tr: Transaction, doc: Node) => void): string {
  const { doc, origins } = parseMarkdown(markdown);
  const { tr } = EditorState.create({ doc });
  change(tr, doc);
  return new Serializer(origins).serialize(tr.doc);
}

/** The position right before a text. */
function find(doc: Node, text: string): number {
  let found = -1;
  doc.descendants((node, position) => {
    const at = node.text?.indexOf(text) ?? -1;
    if (found < 0 && at >= 0) found = position + at;
  });
  assert.ok(found >= 0, text);
  return found;
}

for (const name of readdirSync(corpus)) {
  const bytes = new Uint8Array(readFileSync(join(corpus, name)));
  const file = decodeText(bytes);
  assert.ok(file);
  const { doc, origins } = parseMarkdown(file.text);

  test(`${name}: opening changes no byte`, () => {
    const text = new Serializer(origins).serialize(doc);
    assert.deepEqual(encodeText(text, file.format, file.text).bytes, bytes);
  });

  test(`${name}: means the same when written from scratch`, () => {
    const text = new Serializer(new Map()).serialize(doc.type.create(null, doc.content));
    assert.ok(isSame(parseMarkdown(text).doc, doc), text);
  });

  test(`${name}: an edit in one block leaves the other lines alone`, () => {
    const serializer = new Serializer(origins);
    const lines = file.text.split("\n");
    doc.descendants((node, position) => {
      if (!node.isTextblock) return;
      const at = position + 1 + Math.floor(node.content.size / 2);
      const { tr } = EditorState.create({ doc });
      const text = serializer.serialize(followText(tr.insertText("가X", at)).doc);
      assert.ok(isSame(parseMarkdown(text).doc, tr.doc), text);
      if (text.replace("가X", "") === file.text) return;
      const changed = text.split("\n").filter((line, index) => line !== lines[index]);
      assert.ok(changed.length <= 4, changed.join("\n"));
    });
  });
}

test("a letter in a cell changes nothing else in the table", () => {
  const table = "| 이름   |  값 |\n|:-------|----:|\n| 사과   | 1 |\n|배|2|\n";
  assert.equal(
    edit(table, (tr, doc) => tr.insertText("!", find(doc, "배") + 1)),
    table.replace("배", "배!"),
  );
});

test("a new item takes the marker and the spaces of the list", () => {
  const item = (text: string) =>
    schema.node("list_item", null, [schema.node("paragraph", null, [schema.text(text)])]);
  assert.equal(
    edit("*   a\n*   b\n", (tr, doc) => tr.insert(doc.content.size - 1, item("c"))),
    "*   a\n*   b\n*   c\n",
  );
  assert.equal(
    edit("1. a\n2. b\n3. c\n", (tr) => tr.insert(6, item("new"))),
    "1. a\n2. new\n3. b\n4. c\n",
  );
  assert.equal(
    edit("1. a\n1. b\n", (tr, doc) => tr.insert(doc.content.size - 1, item("c"))),
    "1. a\n1. b\n1. c\n",
  );
});

test("symbols that were typed as text stay text, with as few backslashes as possible", () => {
  const cases: Record<string, string> = {
    "2 * 3 * 4": "2 * 3 * 4\n",
    snake_case_name: "snake_case_name\n",
    "$5 and $10": "$5 and $10\n",
    "# no heading": "\\# no heading\n",
    "1. no list": "1\\. no list\n",
    "- no list": "\\- no list\n",
    "**not bold**": "\\*\\*not bold**\n",
    "<div>": "\\<div>\n",
    "[x](y)": "[x]\\(y)\n",
    "C:\\Users\\이름": "C:\\Users\\이름\n",
    "a & b": "a & b\n",
    "&amp;": "\\&amp;\n",
  };
  for (const [text, expected] of Object.entries(cases)) {
    const doc = schema.node("doc", null, [schema.node("paragraph", null, [schema.text(text)])]);
    const markdown = new Serializer(new Map()).serialize(doc.type.create(null, doc.content));
    assert.ok(isSame(parseMarkdown(markdown).doc, doc), markdown);
    assert.ok(markdown.length <= expected.length, `${markdown} is longer than ${expected}`);
  }
});

test("wide and fixed spaces are kept", () => {
  assert.equal(edit("a\n\n&nbsp;\n\n　들여쓰기\n", (tr) => tr.insertText("b", 2)), "ab\n\n&nbsp;\n\n　들여쓰기\n");
  assert.equal(
    edit("　들여쓰기\n", (tr, doc) => tr.insertText("!", doc.content.size - 1)),
    "　들여쓰기!\n",
  );
});

test("changes in different places are combined, others are conflicts", () => {
  const base = "a\nb\nc\nd\ne";
  const merged = mergeLines("a\nB\nc\nd\ne", base, "a\nb\nc\nd\nE\nf");
  assert.equal(merged.conflicts, 0);
  assert.equal(resolve(merged, "mine"), "a\nB\nc\nd\nE\nf");
  const conflict = mergeLines("a\nmine\nc\nd\ne", base, "a\ntheirs\nc\nd\nE");
  assert.equal(conflict.conflicts, 1);
  assert.equal(resolve(conflict, "mine"), "a\nmine\nc\nd\nE");
  assert.equal(resolve(conflict, "theirs"), "a\ntheirs\nc\nd\nE");
  assert.equal(resolve(conflict, "both"), "a\nmine\n\ntheirs\nc\nd\nE");
});

const bytesOf = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((part) => (typeof part === "string" ? [...Buffer.from(part)] : part)));

function change(bytes: Uint8Array, replace: (text: string) => string) {
  const file = decodeText(bytes);
  assert.ok(file);
  return { ...encodeText(replace(file.text), file.format, file.text), file };
}

test("encodings and line breaks are kept", () => {
  // "한글" and "값" in EUC-KR. Node cannot read the letters that only CP949 has, but browsers can.
  const korean = bytesOf([0xc7, 0xd1, 0xb1, 0xdb], "\r\nabc ", [0xb0, 0xa1], "\r\n");
  const { file, bytes } = change(korean, (text) => text.replace("abc", "값"));
  assert.equal(file.format.encoding, "euc-kr");
  assert.equal(file.text, "한글\nabc 가\n");
  assert.deepEqual(
    bytes,
    bytesOf([0xc7, 0xd1, 0xb1, 0xdb], "\r\n", [0xb0, 0xaa], " ", [0xb0, 0xa1], "\r\n"),
  );
  assert.deepEqual(change(korean, (text) => `${text}😀`).missing, ["😀"]);

  const wide = bytesOf([0xff, 0xfe, 0x00, 0xac, 0x0a, 0x00]);
  assert.equal(decodeText(wide)?.text, "가\n");
  assert.deepEqual(
    change(wide, (text) => `${text}a`).bytes,
    bytesOf([0xff, 0xfe, 0x00, 0xac, 0x0a, 0x00, 0x61, 0x00]),
  );
  const big = bytesOf([0xfe, 0xff, 0xac, 0x00]);
  assert.deepEqual(change(big, (text) => text).bytes, big);
});

test("each line keeps its own break in a file with several kinds", () => {
  const mixed = bytesOf("a\r\nb\nc\r\nd\re");
  assert.equal(
    Buffer.from(change(mixed, (text) => text.replace("b", "B\nnew")).bytes ?? []).toString(),
    "a\r\nB\nnew\r\nc\r\nd\re",
  );
});

test("a file that is not text is refused", () => {
  assert.equal(decodeText(bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0xd])), null);
  assert.equal(decodeText(bytesOf([0xff, 0xff, 0x80])), null);
});

/** Types a text right before another one, as the editor does it, and saves. */
function typed(markdown: string, before: string, word: string, marks: string[] = []): { file: string; doc: Node } {
  const { doc, origins } = parseMarkdown(markdown);
  const state = EditorState.create({ doc });
  const at = find(doc, before);
  let { tr } = state;
  if (word) tr = tr.insertText(word, at);
  for (const name of marks) tr = tr.addMark(at, at + word.length + before.length, schema.marks[name].create());
  tr = followText(tr);
  return { file: new Serializer(origins).serialize(tr.doc), doc: tr.doc };
}

const struck = (markdown: string) => {
  const found: string[] = [];
  parseMarkdown(markdown).doc.descendants((node) => {
    if (node.marks.some(({ type }) => type.name === "strike")) found.push(node.text ?? "");
  });
  return found;
};

test("one or two tildes strike through, and a backslash keeps them as text", () => {
  assert.deepEqual(struck("~취소~"), ["취소"]);
  assert.deepEqual(struck("~~취소~~"), ["취소"]);
  assert.deepEqual(struck("10~20명, 30~40명"), ["20명, 30"]);
  assert.deepEqual(struck("10\\~20명, 30\\~40명"), []);
});

test("ranges typed on the page stay text", () => {
  const { file, doc } = typed("참가비 명", "명", "10~20, 30~40");
  assert.match(file, /\\~/);
  assert.ok(isSame(parseMarkdown(file).doc, doc), file);
  assert.deepEqual(struck(file), []);
});

test("editing a line leaves its other symbols as they were written", () => {
  const texts = ["10\\~20명, 30\\~40명 끝", "~취소~ 끝", "~~취소~~는 끝", "**굵게(강조)**는 끝", "**\"인용\"**이라고 끝", "*기울임(강조)*은 끝", "값 $`x`$ 끝", ":+1: 끝"];
  for (const text of texts) assert.equal(typed(text, "끝", "새 ").file, text.replace("끝", "새 끝"));
});

test("formats made on the page survive where their symbols would not work", () => {
  for (const [name, tag] of [["strong", "strong"], ["em", "em"], ["strike", "del"]]) {
    const { doc, origins } = parseMarkdown("굵게(강조)는 끝");
    const { tr } = EditorState.create({ doc });
    tr.addMark(1, 7, schema.marks[name].create());
    const file = new Serializer(origins).serialize(tr.doc);
    assert.equal(file, `<${tag}>굵게(강조)</${tag}>는 끝`);
    assert.ok(isSame(parseMarkdown(file).doc, tr.doc), file);
  }
});

test("formulas are written so that they work next to letters", () => {
  const write = (...content: (string | Node)[]) => {
    const parts = content.map((part) => (typeof part === "string" ? schema.text(part) : part));
    const doc = schema.node("doc", null, [schema.node("paragraph", null, parts)]);
    const file = new Serializer(new Map()).serialize(doc);
    assert.ok(isSame(parseMarkdown(file).doc, doc), file);
    return file;
  };
  const formula = schema.node("math_inline", { value: "x" });
  assert.equal(write("값 ", formula, "는"), "값 $x$는\n");
  assert.equal(write("값", formula, "는"), "값$`x`$는\n");
  assert.equal(write("a ", formula, "5"), "a $`x`$5\n");
  assert.equal(write("a ", schema.node("math_inline", { value: "`x" }), "5"), "a $`` `x ``$5\n");
});

test("a fence for a formula and a row of plus signs stay as they are", () => {
  const { doc } = parseMarkdown("~~~~math\nx^2\n~~~~\n\n+++\na = 1\n+++\n");
  assert.deepEqual(doc.content.content.map(({ type }) => type.name), ["math_block", "paragraph"]);
  const edited = edit("~~~~math\nx^2\n~~~~\n", (tr) => tr.setNodeAttribute(0, "value", "y"));
  assert.equal(edited, "~~~~math\ny\n~~~~\n");
});

test("a style that GitHub ignores is kept in the file", () => {
  const table = '<table><tr><td style="text-align: center">a</td><td align="right">b</td></tr></table>';
  const { doc } = parseMarkdown(table);
  assert.deepEqual([0, 1].map((index) => doc.child(0).child(0).child(index).attrs.align), [null, "right"]);
  assert.equal(edit(table, (tr, at) => tr.insertText("x", find(at, "a"))), table.replace(">a<", ">xa<"));
});

// Each of these was once written in a way that read back as something else.
const ADDRESSES = "Auto https://example.com and https://example.com/bare_url_x and a@b.co.";
for (const [name, markdown, before, word, marks] of [
  ["brackets in an address", ADDRESSES, "example.com/bare", "[a](b)", []],
  ["an entity in an address", ADDRESSES, "example.com/bare", "&amp;", []],
  ["tildes in an address", ADDRESSES, "example.com/bare", "~~", []],
  ["stars in an address", ADDRESSES, "example.com/bare", "**", []],
  ["a backslash in an address", ADDRESSES, "_x", "\\", []],
  ["a backtick in an address", ADDRESSES, "/bare", "`", []],
  ["a picture's symbol after an address", ADDRESSES, " and ", "![", []],
  ["a part of an address struck through", ADDRESSES, "b.co", "", ["strike"]],
  ["an address that is only text, next to a tag", "Auto https:/x/example.com and https://example.com/bare_url_x", "x/example", "<b>", []],
  ["text that looks like a box", "- y, #tag\n- z", "y, #tag", "[x] ", []],
  ["a space at the start of a line", "one\\\ntwo", "two", " # ", []],
  ["a tab and a fence in a list", "1. one\\\n   two", "two", "\t``` ", []],
  ["fixed spaces in code", "one two", "two", " \u00a0 ", ["code"]],
] as [string, string, string, string, string[]][]) {
  test(`reads back: ${name}`, () => {
    const { file, doc } = typed(markdown, before, word, marks);
    const back = parseMarkdown(file).doc;
    assert.ok(isSame(back, doc), `${file}\n${doc}\n${back}`);
    // A second save changes nothing.
    const again = parseMarkdown(file);
    assert.equal(new Serializer(again.origins).serialize(again.doc), file);
  });
}

test("reads back: an underlined heading at the start of a callout", () => {
  const { doc } = parseMarkdown("Title of\npage\n===\n\ntext");
  const { origins } = parseMarkdown("Title of\npage\n===\n\ntext");
  const callout = schema.nodes.callout.create({ kind: "NOTE" }, doc.content);
  const file = new Serializer(origins).serialize(doc.type.create(doc.attrs, callout));
  assert.ok(isSame(parseMarkdown(file).doc.child(0), callout), file);
});

test("reads back: empty items in a quote, right after text", () => {
  const { doc } = parseMarkdown("> a\n>\n> - -");
  const file = new Serializer(new Map()).serialize(doc);
  assert.ok(isSame(parseMarkdown(file).doc, doc), file);
});

test("reads back: a line break in bold text of a heading", () => {
  const [paragraph] = [parseMarkdown("one **two\\\nthree**").doc.child(0)];
  const heading = schema.nodes.heading.create({ level: 2 }, paragraph.content);
  const file = new Serializer(new Map()).serialize(schema.nodes.doc.create(null, heading));
  assert.ok(isSame(parseMarkdown(file).doc.child(0), heading), file);
});

test("reads back: fixed spaces at the edges of a toggle's title", () => {
  const source = "<details>\n<summary>\u00a0 one \u00a0 two \u00a0</summary>\n\ntext\n\n</details>\n";
  const { doc } = parseMarkdown(source);
  const file = new Serializer(new Map()).serialize(doc);
  assert.ok(isSame(parseMarkdown(file).doc, doc), file);
  assert.equal(doc.child(0).child(0).textContent, "\u00a0 one \u00a0 two \u00a0");
});

test("a single line break shows as one, but pictures stay in a row", () => {
  const shown = (text: string) => {
    const tags: string[] = [];
    parseMarkdown(text).doc.descendants((node) => {
      if (node.type === schema.nodes.soft_break) tags.push((schema.nodes.soft_break.spec.toDOM?.(node) as string[])[0]);
    });
    return tags.join();
  };
  assert.equal(shown("one\ntwo **three\nfour**\n"), "br,br");
  assert.equal(shown("- one\n  two\n\n> three\n> four\n"), "br,br");
  assert.equal(shown("![a](a.png)\n[![b](b.png)](https://example.com)\n"), "span");
  assert.equal(shown("![a](a.png)\ntext\n"), "br");
  assert.equal(edit("one\ntwo\n", (tr, doc) => tr.insertText("x", find(doc, "two"))), "one\nxtwo\n");
});

test("a word right after a line break can change without the breaks of its paragraph", () => {
  const text = "one two\nthree four\nfive six\n";
  const insert = (word: string, given: string) => edit(text, (tr, doc) => tr.insertText(given, find(doc, word)));
  assert.equal(insert("three", "x"), text.replace("three", "xthree"));
  assert.equal(insert("five", "and "), text.replace("five", "and five"));
  assert.equal(edit(text, (tr, doc) => tr.delete(find(doc, "five"), find(doc, "five") + 5)), text.replace("five ", ""));
});
