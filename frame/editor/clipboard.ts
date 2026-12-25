import { Fragment, type Node, type ResolvedPos, Slice } from "prosemirror-model";
import { Plugin, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { addressOf } from "../markdown/links";
import { isSimple } from "../markdown/html";
import { parseMarkdown } from "../markdown/parse";
import { schema } from "../markdown/schema";
import { Serializer } from "../markdown/serialize";
import { blockAt, lastOf, parentOf, pathAt, replaceDoc, updateBlocks } from "./blocks";
import { cursorIn } from "./block-selection";
import type { Env } from "./env";
import { gridOf } from "./grid";
import { cellPlace } from "./table";

const { nodes, marks } = schema;

/** What other programs get as text: Markdown, or the plain words if there is nothing to it. */
export function sliceToText(slice: Slice): string {
  const { content } = slice;
  const isPlain = (node: Node) =>
    node.isTextblock &&
    (node.type === nodes.code_block ||
      (node.type === nodes.paragraph && childrenAre(node, (child) => child.isText && !child.marks.length)));
  if (content.childCount === 1 && content.firstChild && isPlain(content.firstChild)) {
    return content.firstChild.textContent;
  }
  const first = content.firstChild;
  if (first && first.type !== nodes.table && first.type.spec.tableRole) {
    // Cells go into spreadsheets with tabs between them. Merged ones leave the places behind them empty.
    const table = nodes.table.create(null, first.type === nodes.table_row ? content : nodes.table_row.create(null, content));
    const { rows, cells, width } = gridOf(table);
    const texts = rows.map(() => Array.from({ length: width }, () => ""));
    for (const { node, top, left } of cells) texts[top][left] = node.textBetween(0, node.content.size, " ", " ");
    return texts.map((row) => row.join("\t")).join("\n");
  }
  try {
    const doc = nodes.doc.create(null, first?.isInline ? nodes.paragraph.create(null, content) : asBlocks(content));
    return new Serializer(new Map()).serialize(doc).replace(/\n$/, "");
  } catch {
    return content.textBetween(0, content.size, "\n", " ");
  }
}

function asBlocks(content: Fragment): Fragment {
  const { firstChild } = content;
  if (firstChild?.type === nodes.list_item) return Fragment.from(nodes.list.create(null, content));
  if (firstChild?.type === nodes.toggle_title) {
    return Fragment.from(nodes.paragraph.create(null, firstChild.content));
  }
  return content;
}

function childrenAre(node: Node, test: (child: Node) => boolean): boolean {
  let result = true;
  node.forEach((child) => (result &&= test(child)));
  return result;
}

function textToSlice(text: string, $context: ResolvedPos, isPlain: boolean): Slice {
  const lines = text.replace(/\r\n?/g, "\n");
  if (isPlain) {
    const paragraphs = lines.split(/\n{2,}/).map((part) => nodes.paragraph.create(null, inLines(part)));
    return new Slice(Fragment.from(paragraphs), 1, 1);
  }
  const { doc } = parseMarkdown(lines);
  // Spaces around a word that is pasted into a sentence.
  const [only] = [doc.firstChild];
  if (doc.childCount === 1 && only?.type === nodes.paragraph) {
    const [start] = /^[ \t]*/.exec(lines) ?? [""];
    const [end] = /[ \t]*$/.exec(lines) ?? [""];
    const spaces = (space: string) => (space ? Fragment.from(schema.text(space)) : Fragment.empty);
    const content = lines.trim() ? spaces(start).append(only.content).append(spaces(end)) : spaces(start);
    return new Slice(Fragment.from(nodes.paragraph.create(null, content)), 1, 1);
  }
  const isText = (node: Node | null) => node?.type === nodes.paragraph;
  const start = isText(doc.firstChild) && $context.parent.content.size > 0 ? 1 : 0;
  const end = isText(doc.lastChild) ? 1 : 0;
  return new Slice(withoutIds(doc.content), start, end);
}

/** In a cell, paragraphs become lines, because Markdown's own tables can hold these. */
function forCell(slice: Slice, view: EditorView): Slice {
  const place = cellPlace(view.state);
  const { content } = slice;
  let isText = content.childCount > 1;
  content.forEach(({ type }) => (isText &&= type === nodes.paragraph));
  if (!isText || !place || !isSimple(place.cell)) return slice;
  let lines = Fragment.empty;
  content.forEach((node, _, index) => {
    if (index > 0) lines = lines.addToEnd(nodes.hard_break.create());
    lines = lines.append(node.content);
  });
  return new Slice(Fragment.from(nodes.paragraph.create(null, lines)), 1, 1);
}

/** Front matter from another file is only an example here, unless this one is empty. */
function withoutFrontMatter(slice: Slice, view: EditorView): Slice {
  if (view.state.doc.textContent === "" && view.state.doc.childCount === 1) return slice;
  if (slice.content.firstChild?.type !== nodes.front_matter) return slice;
  const { value } = slice.content.firstChild.attrs as { value: string };
  const code = nodes.code_block.create({ info: "yaml" }, value ? schema.text(value) : null);
  return new Slice(slice.content.replaceChild(0, code), 0, slice.openEnd);
}

/** Pasted text has no source in this file. */
function withoutIds(content: Fragment): Fragment {
  const result: Node[] = [];
  content.forEach((node) => {
    if (node.isText) result.push(node);
    else {
      const attrs = "id" in node.attrs ? { ...node.attrs, id: null } : node.attrs;
      result.push(node.type.create(attrs, withoutIds(node.content), node.marks));
    }
  });
  return Fragment.from(result);
}

function inLines(text: string): Node[] {
  return text.split("\n").flatMap((line, index) => [
    ...(index > 0 ? [nodes.hard_break.create()] : []),
    ...(line ? [schema.text(line)] : []),
  ]);
}

/** Brings the HTML of other programs into a form that the schema can read. */
function cleanHtml(html: string): string {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  body.querySelectorAll("style, script, meta, link, title, .Apple-interchange-newline").forEach((element) => element.remove());
  for (const cell of body.querySelectorAll("td, th")) {
    // A table in a cell is only for its layout.
    cell.querySelectorAll("table, tbody, thead, tfoot, tr, td, th").forEach((part) => {
      const line = document.createElement("p");
      if (part.localName === "tr") line.append(...part.childNodes);
      part.replaceWith(...(part.localName === "tr" ? [line] : [...part.childNodes, " "]));
    });
    // Paragraphs in a cell become lines, because Markdown's own tables can hold these.
    const parts = [...cell.querySelectorAll("p, div")].filter((part) => !part.closest("li, pre, blockquote"));
    parts.forEach((part, index) => {
      if (part.previousSibling?.textContent?.trim()) part.before(document.createElement("br"));
      if (index < parts.length - 1 && part.textContent) part.append(document.createElement("br"));
      part.replaceWith(...part.childNodes);
    });
  }
  for (const box of body.querySelectorAll('li[role="checkbox"]')) {
    box.setAttribute("data-checked", box.getAttribute("aria-checked") ?? "false");
  }
  // Google Docs puts empty lines between paragraphs, which have a distance of their own here.
  if (body.querySelector('[id^="docs-internal-guid"]')) body.querySelectorAll(":scope > b > br, :scope > br").forEach((element) => element.remove());
  return body.innerHTML;
}

/** Several lines from a code editor, unless they are Markdown or simple text there. */
function codeIn(data: DataTransfer, text: string): Node | null {
  const mode = /"mode":"([\w+#.-]+)"/.exec(data.getData("vscode-editor-data"))?.[1];
  if (!mode || /^(markdown|mdx|plaintext)$/.test(mode) || !text.trim().includes("\n")) return null;
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  return nodes.code_block.create({ info: mode }, schema.text(lines));
}

const imagesIn = (data: DataTransfer | null) =>
  [...(data?.files ?? [])].filter(({ type }) => type.startsWith("image/"));

/** Stores images next to the document and shows them at a position. */
export async function addImages(view: EditorView, env: Env, files: File[], position?: number): Promise<void> {
  for (const file of files) {
    try {
      const src = await env.addImage(file);
      if (view.isDestroyed) return;
      const image = nodes.image.create({ src, alt: file.name.replace(/\.\w+$/, "").replace(/^image$/i, "") });
      const { state } = view;
      if (cellPlace(state, Math.min(position ?? state.selection.to, state.doc.content.size))) {
        view.dispatch(state.tr.insert(position ?? state.selection.to, image).scrollIntoView());
        continue;
      }
      const path = pathAt(state.doc, Math.min(position ?? state.selection.to, state.doc.content.size - 1), true);
      const place = path ? [...parentOf(path), lastOf(path) + 1] : [0];
      const block = path && blockAt(state.doc, path);
      const isEmpty = block?.node.type === nodes.paragraph && !block.node.content.size;
      const next = updateBlocks(state.doc, parentOf(place), (blocks) => [
        ...blocks.slice(0, lastOf(place) - (isEmpty ? 1 : 0)),
        { node: nodes.paragraph.create(null, image), list: null },
        ...blocks.slice(lastOf(place)),
      ]);
      const tr = replaceDoc(state.tr, next);
      const shown = [...parentOf(place), lastOf(place) - (isEmpty ? 1 : 0)];
      view.dispatch(cursorIn(tr, shown, 1).scrollIntoView());
    } catch (error) {
      window.dispatchEvent(new CustomEvent("notice", { detail: (error as Error).message }));
    }
  }
}

export function clipboard(env: Env): Plugin {
  return new Plugin({
    props: {
      clipboardTextSerializer: sliceToText,
      clipboardTextParser: (text, $context, isPlain) => textToSlice(text, $context, isPlain),
      transformPastedHTML: cleanHtml,
      transformPasted: (slice, view) => forCell(withoutFrontMatter(slice, view), view),
      handlePaste(view, event) {
        const data = event.clipboardData;
        if (!data) return false;
        const text = data.getData("text/plain");
        const files = imagesIn(data);
        if (files.length && !text) {
          void addImages(view, env, files);
          return true;
        }
        const { selection, tr } = view.state;
        const address = addressOf(text.trim());
        const isText = selection instanceof TextSelection && !selection.empty && selection.$from.sameParent(selection.$to);
        if (address && isText && selection.$from.parent.type.allowsMarkType(marks.link)) {
          tr.addMark(selection.from, selection.to, marks.link.create({ href: address }));
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, selection.to)).setStoredMarks([]));
          return true;
        }
        if (!text || selection.$from.parent.type.spec.code) return false;
        const code = codeIn(data, text);
        // Their text is Markdown already, and their HTML says less.
        const isMarkdown = data.types.some((type) => /^text\/_notion|^vscode-editor-data$/.test(type));
        if (!code && !isMarkdown) return false;
        const slice = code ? new Slice(Fragment.from(code), 0, 0) : withoutFrontMatter(textToSlice(text, selection.$from, false), view);
        view.dispatch(tr.replaceSelection(slice).scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
        return true;
      },
      handleDrop(view, event) {
        const files = imagesIn(event.dataTransfer);
        if (!files.length) return false;
        event.preventDefault();
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        void addImages(view, env, files, at?.pos);
        return true;
      },
    },
    // Images that came as data inside of HTML get files, too.
    appendTransaction(transactions, _, state) {
      if (!transactions.some((transaction) => transaction.getMeta("paste"))) return null;
      const found: [number, string][] = [];
      state.doc.descendants((node, position) => {
        const { src } = node.attrs as { src?: string };
        if (node.type === nodes.image && src?.startsWith("data:image/")) found.push([position, src]);
      });
      if (found.length) window.dispatchEvent(new CustomEvent("store-images", { detail: found.map(([, src]) => src) }));
      return null;
    },
  });
}

/** Replaces the data of pasted images with files. */
export async function storeImages(view: EditorView, env: Env, sources: string[]): Promise<void> {
  for (const source of new Set(sources)) {
    const [, type = "image/png", data = ""] = /^data:(image\/[\w+.-]+);base64,(.*)$/s.exec(source) ?? [];
    if (!data) continue;
    const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
    try {
      const src = await env.addImage(new File([bytes], `image.${type.slice(6).replace(/\+.*/, "")}`, { type }));
      const { tr } = view.state;
      tr.doc.descendants((node, position) => {
        if (node.type === nodes.image && node.attrs.src === source) tr.setNodeAttribute(position, "src", src);
      });
      if (tr.docChanged) view.dispatch(tr);
    } catch (error) {
      window.dispatchEvent(new CustomEvent("notice", { detail: (error as Error).message }));
    }
  }
}
