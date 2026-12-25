import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { history, undo } from "prosemirror-history";
import { EditorState } from "prosemirror-state";
import { updateTo } from "../frame/markdown/align";
import { isSame } from "../frame/markdown/compare";
import { parseMarkdown } from "../frame/markdown/parse";
import { Serializer } from "../frame/markdown/serialize";
import { changeLines, randomFrom } from "./random";

const folder = join(process.env.DOCS_PLUS_ROOT ?? "", "test/corpus");
const files = readdirSync(folder)
  .filter((name) => name.endsWith(".md"))
  .map((name) => ({ name, text: readFileSync(join(folder, name), "utf8").replace(/\r\n?/g, "\n").replace(/^\ufeff/, "") }));

test("a newer version of a file is shown exactly, and undoing still works", () => {
  for (const { name, text } of files) {
    const random = randomFrom(name.length * 7919);
    let current = text;
    const first = parseMarkdown(text);
    let state = EditorState.create({ doc: first.doc, plugins: [history()] });
    let serializer = new Serializer(first.origins);
    for (let round = 0; round < 40; round += 1) {
      const next = changeLines(current, random);
      const update = updateTo(state.tr, serializer, parseMarkdown(next));
      const isUndoable = round % 2 === 0;
      const before = current;
      state = state.apply(update.tr.setMeta("addToHistory", isUndoable));
      serializer = new Serializer(update.origins);
      assert.equal(serializer.serialize(state.doc), next, `${name}, round ${round}`);
      current = next;
      if (!isUndoable) continue;
      // Empty lines between blocks are not part of the document.
      if (!undo(state, (tr) => (state = state.apply(tr)))) continue;
      // Empty lines between lists can differ from before, but nothing that has a meaning.
      current = serializer.serialize(state.doc);
      // Code without an end goes on in the empty lines after it.
      const parsed = parseMarkdown(before);
      const isOpen = [...parsed.origins.values()].some(
        ({ node, source }) => node.type.name === "code_block" && /^(```|~~~)/.test(source) && !/\n\W*(```|~~~)\s*$/.test(source),
      );
      if (isOpen) continue;
      assert.ok(isSame(parseMarkdown(current).doc, parsed.doc), `${name}, undo in round ${round}: ${JSON.stringify([before, next, current])}`);
    }
  }
});

test("blocks that did not change stay the same nodes", () => {
  const { doc, origins } = parseMarkdown("# a\n\nb\n\n- c\n- d\n");
  const state = EditorState.create({ doc });
  const { tr } = updateTo(state.tr, new Serializer(origins), parseMarkdown("# a\n\nb\n\nnew\n\n- c\n- x\n- d\n"));
  assert.equal(tr.doc.child(0), doc.child(0));
  assert.equal(tr.doc.child(1), doc.child(1));
});
