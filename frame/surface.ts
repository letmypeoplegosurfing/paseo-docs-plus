import type { Mark, TextLine } from "./changes";

export interface Span {
  from: number;
  to: number;
}

/** What the bar around the text needs from it, whichever editor shows it. */
export interface Surface {
  getText(): string;
  /** Shows a newer version of the file. */
  setText(text: string, isUndoable?: boolean): void;
  /** The selected text, or all of it. */
  words(): string;
  hasSelection(): boolean;
  focus(): void;
  destroy(): void;
  headings(): { level: number; text: string; go(): void; element(): Element | null }[];
  search(query: string): void;
  step(direction: -1 | 1): void;
  replace(query: string, text: string, all: boolean): void;
  /** Which match is the current one, and how many there are. */
  matches(query: string): [number, number];
  endSearch(): void;

  // For the marks of changes, see review.ts. Places are those of the editor.
  /** The lines of the text as it is, or of another version of it. */
  lines(text?: string): TextLine[];
  /** Where the last version of the file began to differ from the one before. */
  readonly changedAt: number;
  /** Someone is entering a letter from several keys, which must not be disturbed. */
  readonly isComposing: boolean;
  /** As they are after everything that was written since they were set. */
  readonly marks: readonly Mark[];
  /** Null leaves the marks as they are. */
  setMarks(marks: readonly Mark[] | null, current: number): void;
  /** Where a mark is on the screen, unless that is not drawn. */
  rectOf(mark: Mark): DOMRect | null;
  /** How far down a place is, in pixels of the whole text. */
  topOf(place: number): number;
  /** Opens what a place is hidden in. */
  open(place: number): void;
  /** What is on the screen, with this many pixels above and below it. */
  inView(margin?: number): Span;

  // For notes.
  selected(): Span[];
  /** Leaves the cursor at its end. */
  clearSelection(): void;
  /** The first and last line in the file, counted from 1. */
  linesAt(span: Span): [first: number, last: number];
  headingAbove(place: number): string | undefined;
  /** Whether the menu at the selection has a button for notes. */
  hasNoteButton(): boolean;
}
