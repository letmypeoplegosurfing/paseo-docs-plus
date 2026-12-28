import { nameToEmoji } from "gemoji";
import type { Node } from "prosemirror-model";
import { type EditorState, Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { h } from "../../viewer/dom";

interface Found {
  from: number;
  to: number;
  emoji: string;
}

/** Codes such as :smile: at the start, after a space or after another one, as on GitHub. */
export function emojisIn(text: string): Found[] {
  const found: Found[] = [];
  let end = 0;
  for (const match of text.matchAll(/:([\w+-]+)(?=:)/g)) {
    const from = match.index;
    const emoji = Object.hasOwn(nameToEmoji, match[1]) ? nameToEmoji[match[1]] : undefined;
    if (!emoji || from < end || (from > 0 && from !== end && !/[ \n]/.test(text[from - 1]))) continue;
    end = from + match[0].length + 1;
    found.push({ from, to: end, emoji });
  }
  return found;
}

/** The text as people read it. */
export function withEmojis(text: string): string {
  let result = "";
  let end = 0;
  for (const { from, to, emoji } of emojisIn(text)) {
    result += text.slice(end, from) + emoji;
    end = to;
  }
  return result + text.slice(end);
}

function decorate(doc: Node): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, position) => {
    if (node.type.spec.code) return false;
    if (!node.isText || node.marks.some(({ type }) => type.name === "code")) return true;
    for (const { from, to, emoji } of emojisIn(node.text ?? "")) {
      const show = () => h("span", { class: "emoji", contenteditable: "false" }, emoji);
      decorations.push(Decoration.widget(position + from, show, { key: emoji, marks: node.marks }));
      decorations.push(Decoration.inline(position + from, position + to, { class: "emoji-code" }, { from: position + from, to: position + to }));
    }
    return true;
  });
  return DecorationSet.create(doc, decorations);
}

const key = new PluginKey<DecorationSet>("emoji");

/** Shows emojis in place of their codes, which stay in the text. The one with the cursor shows its code. */
export const emojis = new Plugin<DecorationSet>({
  key,
  state: {
    init: (_, { doc }) => decorate(doc),
    apply: (tr, last) => (tr.docChanged ? decorate(tr.doc) : last),
  },
  props: {
    decorations(state: EditorState) {
      const all = key.getState(state);
      const { empty, head } = state.selection;
      if (!all || !empty) return all;
      const open = all.find(head, head, ({ from, to }) => from !== undefined && from < head && head < to);
      return open.length ? all.remove(all.find(open[0].from, open[0].to)) : all;
    },
  },
});
