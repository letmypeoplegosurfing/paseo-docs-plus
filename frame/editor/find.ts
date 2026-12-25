import type { Node } from "prosemirror-model";
import { type EditorState, Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";

interface Search {
  query: string;
  matches: { from: number; to: number }[];
  index: number;
}
const none: Search = { query: "", matches: [], index: 0 };
const key = new PluginKey<Search>("find");

/** The matches in each block of text. Letters in different formats count as one text. */
export function findIn(doc: Node, query: string): Search["matches"] {
  const matches: Search["matches"] = [];
  const wanted = query.toLowerCase();
  if (!wanted) return matches;
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    const text = node.textBetween(0, node.content.size, null, "\ufffc").toLowerCase();
    // Some letters have another length in lower case.
    if (text.length !== node.content.size) return false;
    for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
      matches.push({ from: position + 1 + at, to: position + 1 + at + wanted.length });
    }
    return false;
  });
  return matches;
}

export const finder = new Plugin<Search>({
  key,
  state: {
    init: () => none,
    apply(tr, search, _, state) {
      const next = { ...search, ...(tr.getMeta(key) as Partial<Search> | undefined) };
      if (next.query === search.query && !tr.docChanged) return next;
      const matches = findIn(state.doc, next.query);
      return { ...next, matches, index: Math.min(next.index, Math.max(0, matches.length - 1)) };
    },
  },
  props: {
    decorations(state) {
      const { matches, index } = key.getState(state) ?? none;
      if (!matches.length) return null;
      return DecorationSet.create(
        state.doc,
        matches.map(({ from, to }, other) =>
          Decoration.inline(from, to, { class: other === index ? "match current" : "match" }),
        ),
      );
    },
  },
});

export const searchOf = (state: EditorState) => key.getState(state) ?? none;

export function search(view: EditorView, query: string): void {
  const { state } = view;
  const { from } = state.selection;
  const matches = findIn(state.doc, query);
  const index = Math.max(0, matches.findIndex((match) => match.from >= from));
  view.dispatch(state.tr.setMeta(key, { query, index }));
  show(view);
}

export function step(view: EditorView, direction: -1 | 1): void {
  const { matches, index } = searchOf(view.state);
  if (!matches.length) return;
  const next = (index + direction + matches.length) % matches.length;
  view.dispatch(view.state.tr.setMeta(key, { index: next }));
  show(view);
}

function show(view: EditorView): void {
  view.dom.querySelector(".match.current")?.scrollIntoView({ block: "center" });
}

export function replace(view: EditorView, text: string, all: boolean): void {
  const { matches, index } = searchOf(view.state);
  if (!matches.length) return;
  const { tr } = view.state;
  const chosen = all ? [...matches].reverse() : [matches[index]];
  for (const { from, to } of chosen) tr.insertText(text, from, to);
  // Go on after the new text, which could contain the query.
  if (!all) {
    const end = tr.mapping.map(chosen[0].to);
    const next = findIn(tr.doc, searchOf(view.state).query).findIndex((match) => match.from >= end);
    tr.setMeta(key, { index: Math.max(0, next) });
  }
  view.dispatch(tr);
  show(view);
}

export function endSearch(view: EditorView): void {
  const { query, matches, index } = searchOf(view.state);
  if (!query) return;
  const { tr } = view.state;
  const match = matches[index];
  if (match) tr.setSelection(TextSelection.create(tr.doc, match.from, match.to));
  view.dispatch(tr.setMeta(key, none));
}
