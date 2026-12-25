import type { Mark, MarkType, ResolvedPos } from "prosemirror-model";
import { type Command, EditorState, Plugin, PluginKey, TextSelection, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { addressBefore } from "../markdown/links";
import { isSimple } from "../markdown/html";
import { schema } from "../markdown/schema";
import { ALONE, blockAt, isCell, type Kind, lastOf, parentOf, pathAt, replaceDoc, updateBlocks } from "./blocks";
import { cursorIn } from "./block-selection";
import { turnInto } from "./commands";

const { nodes, marks } = schema;

/** Runs a command on the document after a transaction and adds its steps to that. */
export function then(tr: Transaction, command: Command): Transaction {
  // Without plugins, whose own changes would not be in the transaction.
  command(EditorState.create({ doc: tr.doc, selection: tr.selection }), (more) => {
    for (const step of more.steps) tr.step(step);
    tr.setSelection(more.selection.getBookmark().resolve(tr.doc));
  });
  return tr;
}

interface Input {
  state: EditorState;
  /** The text of the block before the cursor, with what was typed last. */
  text: string;
  /** What is not in the document yet. Empty after an input method, which writes on its own. */
  typed: string;
  /** Where the block's text starts, and where the cursor is. */
  start: number;
  end: number;
}
type Rule = (input: Input) => Transaction | null;

/** Symbols at the start of a line that turn it into another block. */
const BLOCKS: [RegExp, (match: RegExpExecArray) => [Kind, Record<string, unknown>?]][] = [
  [/^(#{1,6})\s$/, ([, { length }]) => [`h${length}` as Kind]],
  [/^[-*+]\s$/, () => ["bullet"]],
  [/^\d{1,9}[.)]\s$/, () => ["number"]],
  [/^\[ ?\]$/, () => ["todo", { checked: false }]],
  [/^\[[xX]\]\s$/, () => ["todo", { checked: true }]],
  [/^[>"“]\s$/, () => ["quote"]],
  [/^(?:```|~~~)$/, () => ["code"]],
];

/** In a cell with one line of text, a dash is a dash. Its table would have to become HTML. */
const isInSimpleCell = (state: EditorState, position: number) => {
  const cell = state.doc.resolve(position).node(-1);
  return Boolean(cell && isCell(cell) && isSimple(cell));
};

const blockRule: Rule = ({ state, text, start, end }) => {
  const { type } = state.doc.resolve(end).parent;
  if ((type !== nodes.paragraph && type !== nodes.heading) || isInSimpleCell(state, end)) return null;
  for (const [pattern, read] of BLOCKS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const [kind, attrs] = read(match);
    if (type === nodes.heading && !/^h\d$/.test(kind)) return null;
    const tr = then(state.tr.delete(start, end), turnInto(kind, attrs));
    return kind === "number" ? startAt(tr, Number.parseInt(text, 10)) : tr;
  }
  return null;
};

/** A new list starts with the number that was typed. */
function startAt(tr: Transaction, number: number): Transaction {
  const { $from } = tr.selection;
  const list = $from.node(-2);
  if (number !== 1 && list?.type === nodes.list && list.childCount === 1) {
    tr.setNodeAttribute($from.before(-2), "start", number);
  }
  return tr;
}

const lineRule: Rule = ({ state, text, end }) => {
  if (!/^(?:---|—-)$/.test(text) || state.doc.resolve(end).parent.type !== nodes.paragraph) return null;
  if (isInSimpleCell(state, end)) return null;
  const path = pathAt(state.doc, end);
  // An item has to stay an item.
  if (!path || blockAt(state.doc, path).list) return null;
  const { $from } = state.selection;
  const rest = $from.parent.content.cut($from.parentOffset);
  const next = updateBlocks(state.doc, parentOf(path), (blocks) => {
    const index = lastOf(path);
    const hasText = blocks[index + 1]?.node.isTextblock;
    const after = { node: nodes.paragraph.create(null, rest), list: null };
    return [
      ...blocks.slice(0, index),
      { node: nodes.horizontal_rule.create(), list: null },
      ...(rest.size || !hasText ? [after] : []),
      ...blocks.slice(index + 1),
    ];
  });
  return cursorIn(replaceDoc(state.tr, next), [...parentOf(path), lastOf(path) + 1]);
};

const isEscaped = (text: string, index: number) => {
  let count = 0;
  while (text[index - 1 - count] === "\\") count += 1;
  return count % 2 === 1;
};
const isWord = (letter: string | undefined) => letter !== undefined && /[\p{L}\p{N}]/u.test(letter);
const isSpace = (letter: string | undefined) => letter === undefined || /\s/.test(letter);

interface Found {
  /** Where the opening symbols start in the text. */
  from: number;
  size: number;
  types: MarkType[];
}

/** The format that the symbols at the end of a text complete. `next` is the letter after it. */
export function closedFormat(text: string, next?: string): Found | null {
  const last = text[text.length - 1];
  if (last === "`") return closedBy(text, "`", [marks.code], next);
  if (last === "*" || last === "_") {
    if (text.endsWith(last.repeat(3))) return closedBy(text, last.repeat(3), [marks.strong, marks.em], next);
    return text.endsWith(last + last)
      ? closedBy(text, last + last, [marks.strong], next)
      : closedBy(text, last, [marks.em], next);
  }
  if (last === "~") return closedBy(text, "~~", [marks.strike], next);
  return null;
}

function closedBy(text: string, symbols: string, types: MarkType[], next?: string): Found | null {
  if (!text.endsWith(symbols)) return null;
  const { length } = symbols;
  const end = text.length - length;
  const letter = symbols[0];
  if (isEscaped(text, end) || text[end - 1] === letter || next === letter) return null;
  const isCode = letter === "`";
  if (!isCode && isSpace(text[end - 1])) return null;
  // Underscores do nothing inside of words, as in snake_case.
  if (letter === "_" && isWord(next)) return null;
  for (let from = text.lastIndexOf(symbols, end - 1); from >= 0; from = text.lastIndexOf(symbols, from - 1)) {
    const inside = text.slice(from + length, end);
    const isAlone = text[from - 1] !== letter && text[from + length] !== letter;
    if (isAlone && inside && !isEscaped(text, from)) {
      if (isCode) return { from, size: length, types };
      const opens = !isSpace(inside[0]) && !(letter === "_" && isWord(text[from - 1]));
      return opens ? { from, size: length, types } : null;
    }
    if (from === 0) break;
  }
  return null;
}

/** The text of a block before the cursor. Everything that is not text counts as one letter. */
export const textBefore = ($position: ResolvedPos) =>
  $position.parent.textBetween(0, $position.parentOffset, null, "\ufffc");

const hasCode = (state: EditorState, from: number, to: number) =>
  state.doc.rangeHasMark(from, Math.min(to, state.selection.from), marks.code);

/** What is typed after a format is without it. */
const withoutMarks = (tr: Transaction, { state }: Input, types: MarkType[]) => {
  const set: readonly Mark[] = state.storedMarks ?? state.selection.$from.marks();
  return tr.setStoredMarks(set.filter(({ type }) => !types.includes(type)));
};

const formatRule: Rule = (input) => {
  const { state, text, start, end } = input;
  const { parent, parentOffset } = state.doc.resolve(end);
  const next = parent.textBetween(parentOffset, parent.content.size, null, "\ufffc")[0];
  const found = closedFormat(text, next);
  if (!found || !found.types.every((type) => parent.type.allowsMarkType(type))) return null;
  const { size, types } = found;
  const from = start + found.from;
  const closing = start + text.length - size;
  if (hasCode(state, from, from + size) || hasCode(state, closing, end)) return null;
  const { tr } = state;
  if (closing < end) tr.delete(closing, end);
  tr.delete(from, from + size);
  if (types.includes(marks.code)) tr.removeMark(from, closing - size);
  for (const type of types) tr.addMark(from, closing - size, type.create());
  return withoutMarks(tr, input, types);
};

const linkRule: Rule = (input) => {
  const { state, text, start, end } = input;
  const match = /(!?)\[([^[\]]*)\]\(([^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)$/.exec(text);
  if (!match || isEscaped(text, match.index)) return null;
  const [, bang, label, href] = match;
  const from = start + match.index;
  if (hasCode(state, from, end) || (!bang && !label)) return null;
  const { tr } = state;
  if (bang) return tr.replaceWith(from, end, nodes.image.create({ src: href, alt: label }));
  // Formats of the label stay.
  tr.delete(from + 1 + label.length, end).delete(from, from + 1);
  tr.addMark(from, from + label.length, marks.link.create({ href }));
  return withoutMarks(tr, input, [marks.link]);
};

/** Prices such as $5 and $10 have no letters or signs of a formula between them. */
const FORMULA = /[A-Za-z\\=^_+<>{}]|\d\s*[-*/]\s*\d/;

const mathRule: Rule = ({ state, text, start, end }) => {
  const match = /(?<![\\$])(\$\$?)([^\s$](?:[^$]*[^\s$])?)\1$/.exec(text);
  if (!match || !FORMULA.test(match[2])) return null;
  const from = start + match.index;
  if (hasCode(state, from, end)) return null;
  if (!state.doc.resolve(end).parent.type.contentMatch.matchType(nodes.math_inline)) return null;
  return state.tr.replaceWith(from, end, nodes.math_inline.create({ value: match[2] }));
};

const addressRule: Rule = (input) => {
  const { state, text, typed, end } = input;
  if (!/\S\s$/.test(text) || !typed) return null;
  const tr = linkAddress(state, state.tr, end);
  if (!tr.docChanged) return null;
  tr.insertText(typed, end).removeMark(end, end + typed.length, marks.link);
  return withoutMarks(tr, input, [marks.link]);
};

/** Makes a link of the address that ends at a position. */
export function linkAddress(state: EditorState, tr: Transaction, position: number): Transaction {
  const $position = state.doc.resolve(position);
  if (!$position.parent.type.allowsMarkType(marks.link)) return tr;
  const before = textBefore($position);
  const found = addressBefore(before);
  if (!found) return tr;
  const from = $position.start() + before.lastIndexOf(found.text);
  const to = from + found.text.length;
  if (state.doc.rangeHasMark(from, to, marks.link) || hasCode(state, from, to)) return tr;
  return tr.addMark(from, to, marks.link.create({ href: found.href, auto: "bare" }));
}

interface Conversion {
  tr: Transaction;
  from: number;
  to: number;
  typed: string;
  isBlock: boolean;
}

/** Code that has begun but not ended. Symbols in it are part of it. */
const OPEN_CODE = /(?:^|[^\\`\p{L}\p{N}])`[^\s`][^`]*$/u;

const key = new PluginKey<Conversion | null>("markdown-input");
const RULES: [Rule, isBlock: boolean][] = [
  [blockRule, true],
  [lineRule, true],
  [linkRule, false],
  [formatRule, false],
  [mathRule, false],
  [addressRule, false],
];

function run(view: EditorView, typed: string): boolean {
  const { state } = view;
  const { $from, empty } = state.selection;
  if (view.composing || !empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return false;
  const active = state.storedMarks ?? $from.marks();
  if (marks.code.isInSet(active)) return false;
  // The space that people type after [] out of habit.
  const item = $from.depth > 1 ? $from.node(-1) : null;
  if (typed === " " && item?.attrs.checked === false && item.content.size === 2) return true;
  const end = $from.pos;
  const input = { state, typed, text: textBefore($from) + typed, start: $from.start(), end };
  for (const [rule, isBlock] of RULES) {
    if (!isBlock && OPEN_CODE.test(input.text)) break;
    const tr = rule(input);
    if (!tr) continue;
    view.dispatch(tr.setMeta(ALONE, true).setMeta(key, { tr, from: end, to: end, typed, isBlock }).scrollIntoView());
    return true;
  }
  return false;
}

/** Turns Markdown into what it means while it is typed. */
export const markdownInput = new Plugin<Conversion | null>({
  key,
  state: {
    init: () => null,
    apply(tr, last) {
      const conversion = tr.getMeta(key) as Conversion | undefined;
      if (conversion) return conversion;
      return tr.selectionSet || tr.docChanged ? null : last;
    },
  },
  props: {
    handleTextInput: (view, from, to, text) => from === to && run(view, text),
    handleDOMEvents: {
      compositionend(view) {
        // The view reads the text after this event.
        setTimeout(() => !view.isDestroyed && run(view, ""), 0);
      },
    },
  },
});

/** Right after a conversion, brings the symbols back as they were typed. */
export const undoConversion: Command = (state, dispatch) => {
  const last = key.getState(state);
  if (!last) return false;
  if (dispatch) {
    const { tr } = state;
    for (let index = last.tr.steps.length - 1; index >= 0; index -= 1) {
      tr.step(last.tr.steps[index].invert(last.tr.docs[index]));
    }
    if (last.typed) tr.insertText(last.typed, last.from, last.to);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, last.from + last.typed.length)));
  }
  return true;
};

/** Backspace does the same, but only for blocks. After a format it deletes a letter. */
export const undoBlockConversion: Command = (state, dispatch) =>
  Boolean(key.getState(state)?.isBlock) && undoConversion(state, dispatch);

/** ```js or $$ and Enter. */
export const enterBlock: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== nodes.paragraph) return false;
  const text = $from.parent.textContent;
  const code = /^(?:```|~~~)([\w+#.-]*)$/.exec(text);
  if (!code && text !== "$$") return false;
  const tr = state.tr.delete($from.start(), $from.end());
  dispatch?.(then(tr, turnInto(code ? "code" : "math", code ? { info: code[1] } : undefined)));
  return true;
};

/** True until something else happens after symbols became a block. */
export const isNewBlock = (state: EditorState) => Boolean(key.getState(state)?.isBlock);
