import hljs from "highlight.js/lib/common";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import dart from "highlight.js/lib/languages/dart";
import elixir from "highlight.js/lib/languages/elixir";
import haskell from "highlight.js/lib/languages/haskell";
import latex from "highlight.js/lib/languages/latex";
import nginx from "highlight.js/lib/languages/nginx";
import powershell from "highlight.js/lib/languages/powershell";
import scala from "highlight.js/lib/languages/scala";
import type { Node } from "prosemirror-model";
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "../markdown/schema";

const more = { dockerfile, dart, elixir, haskell, latex, nginx, powershell, scala };
for (const [name, language] of Object.entries(more)) hljs.registerLanguage(name, language);

export const languages = () =>
  [...hljs.listLanguages(), "mermaid"]
    .map((id) => ({ id, name: hljs.getLanguage(id)?.name?.split(",")[0] ?? "Mermaid", words: (hljs.getLanguage(id)?.aliases ?? []).join(" ") }))
    .sort((a, b) => a.name.localeCompare(b.name));

export const languageOf = (info: string) => /^[^\s{]*/.exec(info)?.[0].toLowerCase() ?? "";
export const isLanguage = (name: string) => Boolean(hljs.getLanguage(name)) || name === "mermaid";
export const languageName = (info: string) => {
  const id = languageOf(info);
  if (id === "mermaid") return "Mermaid";
  return hljs.getLanguage(id)?.name?.split(",")[0] ?? info;
};

const MAX_LETTERS = 50_000;

interface Token {
  scope?: string;
  children: (Token | string)[];
}
interface Part {
  from: number;
  to: number;
  class: string;
}
const cache = new WeakMap<Node, Part[]>();

/** The colored parts of a code block, counted from its start. */
function partsOf(node: Node): Part[] {
  const known = cache.get(node);
  if (known) return known;
  const parts: Part[] = [];
  const language = languageOf(node.attrs.info as string);
  if (hljs.getLanguage(language) && node.content.size < MAX_LETTERS) {
    const result = hljs.highlight(node.textContent, { language, ignoreIllegals: true });
    const { rootNode } = (result as unknown as { _emitter: { rootNode: Token } })._emitter;
    let position = 0;
    const visit = (token: Token | string) => {
      if (typeof token === "string") {
        position += token.length;
        return;
      }
      const from = position;
      token.children.forEach(visit);
      if (token.scope && position > from) {
        parts.push({ from, to: position, class: `hljs-${token.scope.split(".")[0]}` });
      }
    };
    visit(rootNode);
  }
  cache.set(node, parts);
  return parts;
}

function decorate(doc: Node): DecorationSet {
  const result: Decoration[] = [];
  doc.descendants((node, position) => {
    if (node.type !== schema.nodes.code_block) return !node.isTextblock;
    for (const part of partsOf(node)) {
      result.push(Decoration.inline(position + 1 + part.from, position + 1 + part.to, { class: part.class }));
    }
    return false;
  });
  return DecorationSet.create(doc, result);
}

export const highlighting = new Plugin<DecorationSet>({
  state: {
    init: (_, { doc }) => decorate(doc),
    apply: (tr, set) => (tr.docChanged ? decorate(tr.doc) : set),
  },
  props: {
    decorations(state) {
      return this.getState(state);
    },
  },
});
