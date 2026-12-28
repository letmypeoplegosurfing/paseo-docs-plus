import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { history, redo, undo } from "prosemirror-history";
import type { Node } from "prosemirror-model";
import { type Command, EditorState, Selection, TextSelection } from "prosemirror-state";
import { BlockSelection } from "../frame/editor/block-selection";
import { blocksIn, isCell, type Kind, type Path } from "../frame/editor/blocks";
import { backspace, deleteBlocks, duplicateBlocks, enter, indent, moveBlocks, moveTo, outdent, turnInto } from "../frame/editor/commands";
import { gridOf } from "../frame/editor/grid";
import {
  addLine,
  alignColumn,
  cellPlace,
  deleteLine,
  mergeCells,
  regularTables,
  shiftLine,
  splitCell,
  toggleHeader,
} from "../frame/editor/table";
import { isSame } from "../frame/markdown/compare";
import { followText } from "../frame/markdown/links";
import { parseMarkdown } from "../frame/markdown/parse";
import { Serializer } from "../frame/markdown/serialize";
import { randomFrom } from "./random";

const folder = join(process.env.DOCS_PLUS_ROOT ?? "", "test/corpus");
const KINDS: Kind[] = ["text", "h1", "h3", "bullet", "number", "todo", "toggle", "quote", "callout", "code"];
const WORDS = ["word", " ", "**", "*", "_", "`", "#", "- ", "1. ", ">", "|", "\\", "<b>", "&amp;", "[a](b)", "한글은", "$", "~~", "~", "(강조)", ":+1:", "\t", "://x.y", "!["];
/** Repeats single cases, such as ONLY="02-wraps.md:12 05-html.md:7". */
const ONLY = process.env.ONLY?.split(" ");
const MARKS = ["strong", "em", "strike", "code"];

type Place = NonNullable<ReturnType<typeof cellPlace>>;

/** Something that the menus of a table do. */
function tableStep(place: Place, random: (below: number) => number): [string, Command] {
  const { rows, width } = gridOf(place.table);
  const axis = random(2) ? "row" : "column";
  const count = axis === "row" ? rows.length : width;
  const at = random(count);
  const { top, left, bottom, right } = place;
  const steps: [string, Command][] = [
    [`add ${axis} ${at}`, addLine(place, axis, random(count + 1))],
    [`delete ${axis} ${at}`, deleteLine(place, axis, at)],
    [`shift ${axis} ${at}`, shiftLine(place, axis, at, random(count + 1))],
    ["merge", mergeCells({ ...place, bottom: Math.min(rows.length, bottom + random(2)), right: Math.min(width, right + random(2)) })],
    ["split", splitCell(place)],
    [`header ${axis}`, toggleHeader(place, axis)],
    ["align", alignColumn(place, left, [null, "left", "center", "right"][random(4)] as "left" | null)],
  ];
  const [label, command] = steps[random(steps.length)];
  return [`${label} at ${top},${left}`, command];
}

/** The first block that differs. */
function difference(a: Node, b: Node): string {
  if (a.type === b.type && !a.isTextblock) {
    for (let index = 0; index < Math.min(a.childCount, b.childCount); index += 1) {
      if (!isSame(a.child(index), b.child(index))) return difference(a.child(index), b.child(index));
    }
  }
  const show = (node: Node) => (String(a) === String(b) ? JSON.stringify(node) : String(node));
  return `  is   ${show(a)}\n  read ${show(b)}`;
}

function hasCodeAtBreak(doc: Node): boolean {
  let result = false;
  doc.descendants((node, _, parent) => {
    result ||= parent?.type.name === "heading" && node.type.name === "soft_break" && node.marks.some(({ type }) => type.name === "code");
  });
  return result;
}

test("whatever is done to a document, its file says the same", () => {
  let steps = 0;
  const problems: string[] = [];
  for (const name of readdirSync(folder).filter((file) => file.endsWith(".md"))) {
    const text = readFileSync(join(folder, name), "utf8").replace(/\r\n?/g, "\n").replace(/^\ufeff/, "");
    for (let seed = Number(process.env.FROM ?? 1); seed <= Number(process.env.SEEDS ?? 20); seed += 1) {
      if (ONLY && !ONLY.includes(`${name}:${seed}`)) continue;
      const random = randomFrom(seed * 7919 + name.length);
      const { doc, origins } = parseMarkdown(text);
      const serializer = new Serializer(origins);
      let state = EditorState.create({ doc, plugins: [history(), regularTables] });
      const done: string[] = [];
      const run = (label: string, command: Command) => {
        done.push(label);
        command(state, (tr) => {
          state = state.apply(tr);
          // The editor does the same after each change, see linksFollowText.
          if (tr.docChanged) state = state.apply(followText(state.tr).setMeta("addToHistory", false));
        });
      };
      const anyPath = (): Path => {
        const path = [random(blocksIn(state.doc).length)];
        for (let node = blocksIn(state.doc)[path[0]]?.node; node && random(2); ) {
          const inner = blocksIn(node);
          // Whole cells cannot be dragged.
          if (!inner.length || isCell(inner[0].node)) break;
          path.push(random(inner.length));
          node = inner[path[path.length - 1]].node;
        }
        return path;
      };
      for (let round = 0; round < 25; round += 1) {
        const at = Selection.near(state.doc.resolve(random(state.doc.content.size + 1)));
        const table = at.$from.depth > 0 && cellPlace(state, at.from);
        const kind = table && random(2) ? 12 : random(12);
        if (kind !== 11) state = state.apply(state.tr.setSelection(at));
        if (kind < 3 && at instanceof TextSelection) {
          const word = WORDS[random(WORDS.length)];
          run(`type ${word}`, (now, dispatch) => (dispatch?.(now.tr.insertText(word)), true));
        } else if (kind === 3) run("enter", enter);
        else if (kind === 4) run("backspace", backspace);
        else if (kind === 5) {
          const next = KINDS[random(KINDS.length)];
          run(`turn into ${next}`, turnInto(next));
        } else if (kind === 6) run("move", moveBlocks(random(2) ? 1 : -1));
        else if (kind === 7) run("indent", random(3) ? indent : outdent);
        else if (kind === 8) run("copy", random(2) ? duplicateBlocks : deleteBlocks);
        else if (kind === 9) {
          const from = anyPath();
          const to = anyPath();
          run(`drag ${from} to ${to}`, moveTo({ parent: from.slice(0, -1), from: from[from.length - 1], to: from[from.length - 1] }, to));
        } else if (kind === 10 && at.$from.parent.isTextblock && !at.$from.parent.type.spec.code) {
          const { $from } = at;
          const mark = state.schema.marks[MARKS[random(MARKS.length)]];
          const start = $from.start() + random($from.parent.content.size + 1);
          const end = start + random($from.end() - start + 1);
          if (mark && start < end) run(`${mark.name} ${start}-${end}`, (now, dispatch) => (dispatch?.(now.tr.addMark(start, end, mark.create())), true));
        } else if (kind === 11) run("undo", random(3) ? undo : redo);
        else if (kind === 12 && table) run(...tableStep(table, random));
        steps += 1;
        const note = () => `${name}, seed ${seed}: ${done.join("; ")}`;
        try {
          state.doc.check();
        } catch (error) {
          assert.fail(`${note()}: ${error}`);
        }
        const file = serializer.serialize(state.doc);
        const back = parseMarkdown(file).doc;
        // Tables have no way to write code with a backslash before a pipe.
        if (/`[^`\n]*\\\\\|[^`\n]*`/.test(file)) break;
        // The parser takes an empty item right after indented code for text, and addresses go on to a "<".
        if (/^(?: {4}|\t).*\n+(?:[-*+]|\d+[.)])\n/m.test(file) || /(?:https?:|www\.)[^\s<]*\\</.test(file)) break;
        // A comment at the start of a line makes HTML of the whole line, and headings have no line breaks.
        if (/^[>\-\d. ]*<!--.*-->.*\S/m.test(file) || hasCodeAtBreak(state.doc)) break;
        if (!isSame(back, state.doc)) {
          problems.push(`${note()}\n${difference(state.doc, back)}${ONLY ? `\n${file}` : ""}`);
          break;
        }
        assert.ok(!(state.selection instanceof BlockSelection) || state.selection.first <= state.selection.last, note());
      }
    }
  }
  assert.equal(problems.join("\n\n"), "");
  assert.ok(ONLY || steps > 1000);
});
