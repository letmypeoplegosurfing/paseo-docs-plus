import type { Node } from "prosemirror-model";
import { NodeSelection, Selection, type Transaction } from "prosemirror-state";
import { redo, undo } from "prosemirror-history";
import { indent, outdent, selectCurrentBlock } from "./editor/commands";
import { isTouch } from "../viewer/dom";
import type { Env } from "./editor/env";
import { endSearch, replace, search, searchOf, step } from "./editor/find";
import { changeMarks, copySelection, OUTSIDE, Visual } from "./editor/visual";
import { touchBar, updateTouchBar } from "./editor/toolbar";
import { updateTo } from "./markdown/align";
import type { Mark, TextLine } from "./changes";
import { lineInFile, linesOf } from "./markdown/lines";
import { type ParsedDocument, parseMarkdown } from "./markdown/parse";
import { schema } from "./markdown/schema";
import { Serializer } from "./markdown/serialize";
import type { Span, Surface } from "./surface";

/** GitHub's way to name a heading in an address. */
export function slugOf(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replace(/ /g, "-");
}

export interface RichOptions {
  env: Env;
  scroller: HTMLElement;
  isEditable: boolean;
  recent: string[];
  onRecent(ids: string[]): void;
  onChange(): void;
  onSelection(): void;
  pickImage(): void;
  addNote(): void;
}


/** Markdown as it looks, edited in place. */
export class Rich implements Surface {
  readonly visual: Visual;
  readonly touchBar: HTMLElement | null = null;
  private serializer: Serializer;
  /** The text of the document as it is. For an unchanged one, that is the file's, letter by letter. */
  private known: { doc: Node; text: string } | null = null;
  private isOutside = false;
  /** Another version of the text, which the marks are compared with. */
  private other: { text: string; parsed: ParsedDocument } | null = null;
  changedAt = 0;

  constructor(text: string, private readonly options: RichOptions) {
    const { doc, origins } = parseMarkdown(text);
    this.serializer = new Serializer(origins);
    this.visual = new Visual(doc, {
      ...options,
      onChange: () => {
        if (!this.isOutside) options.onChange();
      },
      onSelection: () => {
        if (this.touchBar) updateTouchBar(this.touchBar, this.visual.view.state);
        options.onSelection();
      },
    });
    const { view } = this.visual;
    this.known = { doc: view.state.doc, text };
    if (isTouch && options.isEditable) {
      const run = (command: typeof indent) => () => {
        command(view.state, view.dispatch, view);
        view.focus();
      };
      this.touchBar = touchBar(view, options.env, {
        slash: () => {
          view.focus();
          const { from } = view.state.selection;
          const isUsed = view.someProp("handleTextInput", (handle) => handle(view, from, from, "/", () => view.state.tr));
          if (!isUsed) view.dispatch(view.state.tr.insertText(" "));
          if (!isUsed) view.someProp("handleTextInput", (handle) => handle(view, from + 1, from + 1, "/", () => view.state.tr));
        },
        copy: () => copySelection(view),
        indent: run(indent),
        outdent: run(outdent),
        undo: run(undo),
        redo: run(redo),
        addNote: options.addNote,
        selectBlock: () => selectCurrentBlock(view.state, view.dispatch, view),
      });
    }
  }

  get view() {
    return this.visual.view;
  }

  getText(): string {
    const { doc } = this.view.state;
    if (this.known?.doc !== doc) this.known = { doc, text: this.serializer.serialize(doc) };
    return this.known.text;
  }

  setText(text: string, isUndoable = false): void {
    const { state } = this.view;
    this.other = { text: this.getText(), parsed: { doc: state.doc, origins: this.serializer.origins } };
    const { tr, origins } = updateTo(state.tr, this.serializer, parseMarkdown(text));
    this.serializer = new Serializer(origins);
    this.apply(tr.setMeta("addToHistory", isUndoable).setMeta(OUTSIDE, true));
    if (tr.docChanged && this.view.state.doc === state.doc) throw new Error("The newer version was not shown");
    this.known = { doc: this.view.state.doc, text };
    this.changedAt = state.doc.content.findDiffStart(this.view.state.doc.content) ?? 0;
  }

  /** Shows something that the user did not write. */
  private apply(tr: Transaction): void {
    this.isOutside = true;
    try {
      this.view.dispatch(tr);
    } finally {
      this.isOutside = false;
    }
  }

  words(): string {
    const { doc, selection } = this.view.state;
    const { from, to } = !this.hasSelection() ? { from: 0, to: doc.content.size } : selection;
    return doc.textBetween(from, to, "\n", " ");
  }

  hasSelection(): boolean {
    const { selection } = this.view.state;
    return !selection.empty && !(selection instanceof NodeSelection);
  }

  focus(): void {
    this.view.focus();
  }

  destroy(): void {
    this.touchBar?.remove();
    this.visual.destroy();
  }

  headings() {
    const result: ReturnType<Surface["headings"]> = [];
    this.view.state.doc.descendants((node, position) => {
      if (node.type === schema.nodes.heading) {
        const element = () => {
          const found = this.view.nodeDOM(position);
          return found instanceof Element ? found : null;
        };
        result.push({
          level: node.attrs.level as number,
          text: node.textContent,
          element,
          go: () => element()?.scrollIntoView({ block: "start", behavior: "smooth" }),
        });
      }
      return !node.isTextblock;
    });
    return result;
  }

  /** Scrolls to a heading, or to an element that the document names. */
  goTo(name: string): boolean {
    let wanted = name;
    try {
      wanted = decodeURIComponent(name);
    } catch {}
    const counts = new Map<string, number>();
    for (const heading of this.headings()) {
      const slug = slugOf(heading.text);
      const count = counts.get(slug) ?? 0;
      counts.set(slug, count + 1);
      if ((count ? `${slug}-${count}` : slug) !== wanted.toLowerCase()) continue;
      heading.go();
      return true;
    }
    return false;
  }

  search(query: string): void {
    search(this.view, query);
  }

  step(direction: -1 | 1): void {
    step(this.view, direction);
  }

  replace(_: string, text: string, all: boolean): void {
    replace(this.view, text, all);
  }

  matches(): [number, number] {
    const { matches, index } = searchOf(this.view.state);
    return [matches.length ? index + 1 : 0, matches.length];
  }

  endSearch(): void {
    endSearch(this.view);
  }

  lines(text?: string): TextLine[] {
    if (text === undefined || text === this.getText()) return linesOf(this.view.state.doc, this.serializer);
    if (this.other?.text !== text) this.other = { text, parsed: parseMarkdown(text) };
    const { doc, origins } = this.other.parsed;
    return linesOf(doc, new Serializer(origins));
  }

  get isComposing(): boolean {
    return this.view.composing;
  }

  get marks(): readonly Mark[] {
    return changeMarks.getState(this.view.state)?.marks ?? [];
  }

  setMarks(marks: readonly Mark[] | null, current: number): void {
    this.view.dispatch(this.view.state.tr.setMeta(changeMarks, { ...(marks && { marks }), current }));
  }

  rectOf({ from, to, isBlock, isCaption, isAfter }: Mark): DOMRect | null {
    if (isBlock) {
      const block = this.view.nodeDOM(from);
      const element = isCaption && block instanceof Element ? block.querySelector("caption") : block;
      const rect = element instanceof Element ? element.getBoundingClientRect() : null;
      return rect?.width ? new DOMRect(isAfter ? rect.right : rect.left, rect.top, 0, rect.height) : null;
    }
    const place = Math.min(Math.max(1, from), this.view.state.doc.content.size);
    const { node } = this.view.domAtPos(place);
    const element = node instanceof Element ? node : node.parentElement;
    // Text in a closed toggle has no place.
    if (!element?.getClientRects().length) return null;
    const table = element.closest("table")?.getBoundingClientRect();
    const { left, top, bottom } = this.view.coordsAtPos(place, isAfter || from === to && place === this.view.state.doc.content.size ? -1 : 1);
    // Neither has a cell that the table would have to be scrolled to.
    if (table && (left < table.left - 1 || left > table.right + 1)) return null;
    return new DOMRect(left, top, 0, bottom - top);
  }

  topOf(place: number): number {
    const { doc } = this.view.state;
    const { node, offset } = doc.childBefore(Math.min(place + 1, doc.content.size));
    const block = node && this.view.nodeDOM(offset);
    const { scroller } = this.options;
    if (!(block instanceof Element)) return 0;
    const { top, height } = block.getBoundingClientRect();
    return top - scroller.getBoundingClientRect().top + scroller.scrollTop + (height * (place - offset)) / node!.nodeSize;
  }

  open(place: number): void {
    const { tr, doc } = this.view.state;
    const $place = doc.resolve(Math.min(place, doc.content.size));
    for (let depth = $place.depth; depth > 0; depth -= 1) {
      const node = $place.node(depth);
      const isInside = node.type === schema.nodes.toggle && $place.index(depth) > 0;
      if (isInside && !node.attrs.open) tr.setNodeAttribute($place.before(depth), "open", true);
    }
    // It says nothing about the file.
    if (tr.docChanged) this.apply(tr.setMeta("addToHistory", false));
    const { node } = this.view.domAtPos(Math.min(Math.max(1, place), doc.content.size));
    const cell = (node instanceof Element ? node : node.parentElement)?.closest("td, th");
    const table = cell?.closest("table");
    if (!cell || !table) return;
    const [inner, outer] = [cell.getBoundingClientRect(), table.getBoundingClientRect()];
    if (inner.left < outer.left || inner.right > outer.right) table.scrollLeft += inner.left - outer.left - 20;
  }

  inView(margin = 0): Span {
    const { doc } = this.view.state;
    const { top, bottom } = this.options.scroller.getBoundingClientRect();
    const starts: number[] = [];
    doc.forEach((_, offset) => starts.push(offset));
    /** The first block that is not above a height. */
    const firstAt = (y: number, edge: "top" | "bottom") => {
      let low = 0;
      let high = starts.length;
      while (low < high) {
        const half = (low + high) >> 1;
        const block = this.view.nodeDOM(starts[half]);
        if (block instanceof Element && block.getBoundingClientRect()[edge] < y) low = half + 1;
        else high = half;
      }
      return low;
    };
    const first = firstAt(top - margin, "bottom");
    const last = firstAt(bottom + margin, "top");
    return { from: starts[first] ?? doc.content.size, to: starts[last] ?? doc.content.size };
  }

  selected(): Span[] {
    const { selection } = this.view.state;
    return selection.empty ? [] : selection.ranges.map(({ $from, $to }) => ({ from: $from.pos, to: $to.pos }));
  }

  clearSelection(): void {
    const { tr, selection } = this.view.state;
    this.view.dispatch(tr.setSelection(Selection.near(selection.$to, -1)));
  }

  linesAt({ from, to }: Span): [number, number] {
    const { state } = this.view;
    const lineAt = (isEnd: boolean) => lineInFile(state, this.serializer, this.getText(), { from, to }, isEnd);
    const first = lineAt(false);
    return [first, Math.max(first, lineAt(true))];
  }

  headingAbove(place: number): string | undefined {
    let found: string | undefined;
    this.view.state.doc.descendants((node, position) => {
      if (position > place) return false;
      if (node.type === schema.nodes.heading && node.textContent.trim()) found = node.textContent.trim();
      return !node.isTextblock;
    });
    return found;
  }

  hasNoteButton(): boolean {
    const { $from } = this.view.state.selection;
    return this.options.isEditable && (isTouch || !$from.parent.type.spec.code);
  }
}
