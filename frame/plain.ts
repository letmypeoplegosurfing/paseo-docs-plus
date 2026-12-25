import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { findNext, findPrevious, replaceAll, replaceNext, search, SearchQuery, setSearchQuery } from "@codemirror/search";
import { EditorState, StateEffect, StateField, Text, Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, drawSelection, EditorView, keymap } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { diffIndices } from "node-diff3";
import { classOf, type Edit, type Mark, mapMarks, type TextLine } from "./changes";
import { plainLine } from "./markdown/lines";
import type { Span, Surface } from "./surface";

const setMarks = StateEffect.define<{ marks: readonly Mark[] | null; current: number }>();
const changes = StateField.define<{ marks: readonly Mark[]; current: number; set: DecorationSet }>({
  create: () => ({ marks: [], current: -1, set: Decoration.none }),
  update(old, tr) {
    let { marks, current } = old;
    if (tr.docChanged && marks.length) {
      const edits: Edit[] = [];
      tr.changes.iterChanges((from, to, newFrom, newTo) => edits.push({ from, to, newFrom, newTo }), true);
      ({ marks } = mapMarks(marks, edits));
    }
    for (const effect of tr.effects) {
      if (!effect.is(setMarks)) continue;
      marks = effect.value.marks ?? marks;
      current = effect.value.current;
    }
    if (marks === old.marks && current === old.current) return old;
    const drawn = marks.flatMap((mark) => {
      const name = classOf(mark, current);
      return name && mark.from < mark.to ? [Decoration.mark({ class: name }).range(mark.from, mark.to)] : [];
    });
    return { marks, current, set: Decoration.set(drawn, true) };
  },
  provide: (field) => EditorView.decorations.from(field, ({ set }) => set),
});

const colors = HighlightStyle.define([
  { tag: tags.heading, class: "source-heading" },
  { tag: tags.strong, class: "source-strong" },
  { tag: tags.emphasis, class: "source-em" },
  { tag: tags.strikethrough, class: "source-strike" },
  { tag: [tags.link, tags.url], class: "source-link" },
  { tag: tags.monospace, class: "source-code" },
  { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator], class: "source-mark" },
]);

/** Text as it is in the file: plain text files, and the source of Markdown. */
export class Plain implements Surface {
  private readonly view: EditorView;
  changedAt = 0;

  constructor(
    private readonly scroller: HTMLElement,
    text: string,
    options: { isMarkdown: boolean; isEditable: boolean; label: string; onChange(): void; onSelection(): void },
  ) {
    this.view = new EditorView({
      parent: scroller.querySelector(".page") as HTMLElement,
      doc: text,
      extensions: [
        history(),
        drawSelection(),
        EditorView.lineWrapping,
        EditorState.readOnly.of(!options.isEditable),
        EditorView.editable.of(options.isEditable),
        EditorView.contentAttributes.of({ "aria-label": options.label, spellcheck: "false" }),
        search(),
        changes,
        ...(options.isMarkdown ? [markdown({ addKeymap: true }), syntaxHighlighting(colors)] : []),
        keymap.of([...defaultKeymap.filter(({ key }) => key !== "Mod-/"), ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          const isOutside = update.transactions.some((tr) => tr.isUserEvent("outside"));
          if (update.docChanged && !isOutside) options.onChange();
          if (update.selectionSet || update.docChanged) options.onSelection();
        }),
      ],
    });
  }

  getText(): string {
    return this.view.state.doc.toString();
  }

  setText(text: string, isUndoable = false): void {
    const { state } = this.view;
    const before = state.doc.toString().split("\n");
    const after = text.split("\n");
    const edits: { from: number; to: number; insert: string }[] = [];
    const start = (doc: Text, index: number) => (index < doc.lines ? doc.line(index + 1).from : doc.length + 1);
    for (const { buffer1, buffer2 } of diffIndices(before, after)) {
      const from = start(state.doc, buffer1[0]);
      const to = start(state.doc, buffer1[0] + buffer1[1]);
      let insert = after.slice(buffer2[0], buffer2[0] + buffer2[1]).map((line) => `${line}\n`).join("");
      // The last line has no break after it.
      if (to > state.doc.length) {
        const isAll = buffer2[1] === 0 || from > state.doc.length;
        insert = insert.slice(0, -1);
        if (isAll && from > 0) edits.push({ from: from - 1, to: state.doc.length, insert: buffer2[1] ? `\n${insert}` : "" });
        else edits.push({ from, to: state.doc.length, insert });
      } else edits.push({ from, to, insert });
    }
    const annotations = Transaction.addToHistory.of(isUndoable);
    this.view.dispatch({ changes: edits, userEvent: "outside", annotations });
    if (this.getText() !== text) {
      this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: text }, userEvent: "outside", annotations });
    }
    // Everything before the first edit is where it was.
    this.changedAt = Math.min(edits[0]?.from ?? 0, this.view.state.doc.length);
  }

  words(): string {
    const { main } = this.view.state.selection;
    return main.empty ? this.getText() : this.view.state.sliceDoc(main.from, main.to);
  }

  hasSelection(): boolean {
    return !this.view.state.selection.main.empty;
  }

  focus(): void {
    this.view.focus();
  }

  destroy(): void {
    this.view.destroy();
  }

  headings(): { level: number; text: string; go(): void; element(): Element | null }[] {
    return [];
  }

  search(query: string): void {
    const { state } = this.view;
    this.view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: query, literal: true })) });
    if (!query) return;
    // The match at the cursor counts, too.
    this.view.dispatch({ selection: { anchor: state.selection.main.from } });
    findNext(this.view);
  }

  step(direction: -1 | 1): void {
    (direction > 0 ? findNext : findPrevious)(this.view);
  }

  replace(query: string, text: string, all: boolean): void {
    const value = new SearchQuery({ search: query, replace: text, literal: true });
    this.view.dispatch({ effects: setSearchQuery.of(value) });
    (all ? replaceAll : replaceNext)(this.view);
  }

  matches(query: string): [number, number] {
    if (!query) return [0, 0];
    const text = this.getText().toLowerCase();
    const wanted = query.toLowerCase();
    let count = 0;
    let current = 0;
    for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
      count += 1;
      if (at === this.view.state.selection.main.from) current = count;
    }
    return [current, count];
  }

  endSearch(): void {
    this.view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: "" })) });
  }

  lines(text = this.getText()): TextLine[] {
    let from = 0;
    return text.split("\n").map((line) => {
      const start = from;
      from += line.length + 1;
      return plainLine(line, start);
    });
  }

  get isComposing(): boolean {
    return this.view.composing;
  }

  get marks(): readonly Mark[] {
    return this.view.state.field(changes).marks;
  }

  setMarks(marks: readonly Mark[] | null, current: number): void {
    this.view.dispatch({ effects: setMarks.of({ marks, current }) });
  }

  rectOf({ from, isAfter }: Mark): DOMRect | null {
    const rect = this.view.coordsAtPos(from, isAfter ? -1 : 1);
    return rect && new DOMRect(rect.left, rect.top, 0, rect.bottom - rect.top);
  }

  topOf(place: number): number {
    const { top } = this.view.lineBlockAt(Math.min(place, this.view.state.doc.length));
    return top + this.view.documentTop - this.scroller.getBoundingClientRect().top + this.scroller.scrollTop;
  }

  open(): void {}

  inView(margin = 0): Span {
    const { top, bottom } = this.scroller.getBoundingClientRect();
    const placeAt = (y: number) => this.view.lineBlockAtHeight(y - this.view.documentTop);
    return { from: placeAt(top - margin).from, to: placeAt(bottom + margin - 1).to };
  }

  selected(): Span[] {
    return this.view.state.selection.ranges.filter(({ empty }) => !empty).map(({ from, to }) => ({ from, to }));
  }

  clearSelection(): void {
    this.view.dispatch({ selection: { anchor: this.view.state.selection.main.to } });
  }

  linesAt({ from, to }: Span): [number, number] {
    const { doc } = this.view.state;
    return [doc.lineAt(from).number, doc.lineAt(to).number];
  }

  headingAbove(place: number): string | undefined {
    const { state } = this.view;
    let found: string | undefined;
    (ensureSyntaxTree(state, place, 200) ?? syntaxTree(state)).iterate({
      to: place,
      enter: ({ name, from, to }) => {
        if (!/^(?:ATX|Setext)Heading/.test(name)) return;
        const text = state.sliceDoc(from, to).replace(/\n[ \t]*[=-]+[ \t]*$/, "").replace(/^[ \t]*#+[ \t]*|[ \t]+#+[ \t]*$/g, "");
        if (text.trim()) found = text.trim();
      },
    });
    return found;
  }

  hasNoteButton(): boolean {
    return false;
  }
}
