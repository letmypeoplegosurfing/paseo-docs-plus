import assert from "node:assert/strict";
import { test } from "node:test";
import type { Node } from "prosemirror-model";
import { type Command, EditorState, TextSelection } from "prosemirror-state";
import { blockAt, blocksIn, lastOf, parentOf, type Path } from "../frame/editor/blocks";
import { BlockSelection } from "../frame/editor/block-selection";
import {
  backspace,
  deleteBlocks,
  duplicateBlocks,
  enter,
  indent,
  moveBlocks,
  moveTo,
  outdent,
  selectMore,
  turnInto,
} from "../frame/editor/commands";
import { isSame } from "../frame/markdown/compare";
import { parseMarkdown } from "../frame/markdown/parse";
import { Serializer } from "../frame/markdown/serialize";

const CURSOR = "¦";

function find(doc: Node, text: string): number {
  let found = -1;
  doc.descendants((node, position) => {
    const at = node.text?.indexOf(text) ?? -1;
    if (found < 0 && at >= 0) found = position + at;
  });
  return found;
}

/** Runs commands on Markdown where ¦ is the cursor. The result has the cursor in it, too. */
function run(markdown: string, ...commands: Command[]): string {
  const { origins, doc } = parseMarkdown(markdown.replace(CURSOR, ""));
  const marked = parseMarkdown(markdown).doc;
  const at = find(marked, CURSOR);
  assert.ok(at >= 0);
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, at) });
  for (const command of commands) {
    assert.ok(command(state, (tr) => (state = state.apply(tr))), command.name);
    state.doc.check();
  }
  const text = new Serializer(origins).serialize(state.doc);
  assert.ok(isSame(parseMarkdown(text).doc, state.doc), text);
  if (state.selection instanceof BlockSelection) {
    return `${text}[${[...state.selection.parent, state.selection.first].join(".")}-${state.selection.last}]`;
  }
  const { tr } = state;
  return new Serializer(origins).serialize(tr.insertText(CURSOR, state.selection.head).doc);
}

const cases: [string, string, Command[], string][] = [
  ["a paragraph becomes a heading", "a¦b\n\nc\n", [turnInto("h2")], "## a¦b\n\nc\n"],
  ["a paragraph joins the list before it", "- a\n\nb¦\n\n- c\n", [turnInto("bullet")], "- a\n- b¦\n- c\n"],
  ["an item becomes text between two lists", "- a\n- b¦\n- c\n", [turnInto("text")], "- a\n\nb¦\n\n- c\n"],
  ["a to-do from an item", "* a¦\n* b\n", [turnInto("todo")], "* [ ] a¦\n* b\n"],
  ["numbers from bullets", "- a¦\n", [turnInto("number")], "1. a¦\n"],
  ["a quote", "a¦\n", [turnInto("quote")], "> a¦\n"],
  ["a quote back to text", "> a¦\n> b\n>\n> c\n", [turnInto("text")], "a¦\nb\n\nc\n"],
  ["a callout is an alert", "a¦\n", [turnInto("callout", { kind: "TIP" })], "> [!TIP]\n> a¦\n"],
  [
    "a toggle takes the children of an item",
    "- a¦\n  - b\n",
    [turnInto("toggle")],
    "<details>\n<summary>a¦</summary>\n\n- b\n\n</details>\n",
  ],
  ["code keeps line breaks", "a\\\n¦b\n", [turnInto("code")], "```\na\n¦b\n```\n"],
  ["code back to text", "```js\na¦\nb\n```\n", [turnInto("text")], "a¦\\\nb\n"],
  ["delete", "a\n\nb¦\n\nc\n", [deleteBlocks], "a¦\n\nc\n"],
  ["delete an item with its children", "- a\n- b¦\n  - c\n- d\n", [deleteBlocks], "- a¦\n- d\n"],
  ["duplicate", "*  a¦\n*  b\n", [duplicateBlocks], "*  a\n*  a¦\n*  b\n"],
  ["move down past a list item", "a¦\n\n- b\n- c\n", [moveBlocks(1)], "- b\n\na¦\n\n- c\n"],
  ["move an item up", "1. a\n2. b¦\n", [moveBlocks(-1)], "1. b¦\n2. a\n"],
  ["move out at the edge", "- a\n  - b¦\n", [moveBlocks(1)], "- a\n- b\n[1-1]"],
  ["indent", "- a\n- b¦\n- c\n", [indent], "- a\n  - b¦\n- c\n"],
  ["indent a paragraph below an item", "1. a\n\nb¦\n", [indent], "1. a\n\n   b¦\n"],
  ["outdent takes the rest along", "- a\n  - b¦\n  - c\n", [outdent], "- a\n- b¦\n  - c\n"],
  ["enter in an item", "- [x] a¦b\n", [enter], "- [x] a\n- [ ] ¦b\n"],
  ["enter at the start of an item", "- [x] ¦ab\n- c\n", [enter], "- [ ]\n- [x] ¦ab\n- c\n"],
  ["enter twice leaves the list", "- a¦\n- b\n", [enter, enter], "- a\n\n¦\n\n- b\n"],
  ["enter twice in a nested item", "- a\n  - b¦\n", [enter, enter], "- a\n  - b\n- ¦\n"],
  ["backspace turns a heading into text", "# ¦a\n", [backspace], "¦a\n"],
  ["backspace joins text", "a\n\n¦b\n", [backspace], "a¦b\n"],
  ["backspace joins the last nested item", "- a\n  - b\n\n¦c\n", [backspace], "- a\n  - b¦c\n"],
  ["backspace selects a rule first", "---\n\n¦a\n", [backspace], "---\n\na\n[0-0]"],
  ["the text, the block, everything", "a¦b\n\nc\n", [selectMore, selectMore, selectMore], "ab\n\nc\n[0-1]"],
  [
    "enter in an open toggle",
    "<details open>\n<summary>a¦</summary>\n\nb\n\n</details>\n",
    [enter],
    "<details open>\n<summary>a</summary>\n\n¦\n\nb\n\n</details>\n",
  ],
];

for (const [name, before, commands, after] of cases) {
  test(name, () => assert.equal(run(before, ...commands), after));
}

const move = (parent: Path, from: number, to: number, place: Path, isCopy = false) => {
  const markdown = "a\n\n- b\n  - c\n- d\n\n> e\n>\n> f\n";
  const { doc, origins } = parseMarkdown(markdown);
  let state = EditorState.create({ doc });
  assert.ok(moveTo({ parent, from, to }, place, isCopy)(state, (tr) => (state = state.apply(tr))));
  const { selection } = state;
  assert.ok(selection instanceof BlockSelection);
  return new Serializer(origins).serialize(state.doc);
};

test("dragging moves blocks into and out of others", () => {
  assert.equal(move([], 0, 0, [2, 1]), "- b\n  - c\n\n  a\n- d\n\n> e\n>\n> f\n".replace("- b\n  - c\n\n  a\n- d", "- b\n  - c\n- d\n\n  a"));
  assert.equal(move([1], 0, 0, [2]), "a\n\n- b\n- c\n- d\n\n> e\n>\n> f\n");
  assert.equal(move([], 1, 2, [3, 2]), "a\n\n> e\n>\n> f\n>\n> - b\n>   - c\n> - d\n");
  assert.equal(move([3], 0, 1, [0]), "e\n\nf\n\na\n\n- b\n  - c\n- d\n\n>\n");
  assert.equal(move([], 0, 0, [4], true), "a\n\n- b\n  - c\n- d\n\n> e\n>\n> f\n\na\n");
});

test("blocks cannot go into themselves", () => {
  const { doc } = parseMarkdown("- b\n  - c\n");
  assert.equal(moveTo({ parent: [], from: 0, to: 0 }, [0, 0])(EditorState.create({ doc })), false);
});

test("paths lead to blocks", () => {
  const { doc } = parseMarkdown("- a\n- b\n\n  c\n");
  const path = [1, 0];
  assert.equal(blockAt(doc, path).node.textContent, "c");
  assert.equal(blocksIn(blockAt(doc, parentOf(path)).node)[lastOf(path)].node.textContent, "c");
});
