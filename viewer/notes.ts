import { icon } from "./icons";
import { addStyle, button, element } from "./style";

/** Where an agent finds something in a document. */
export interface Address {
  /** The first and last page or slide, counted from 1. */
  pages?: [first: number, last: number];
  heading?: string;
  /** The first and last line of a text file, counted from 1. */
  lines?: [first: number, last: number];
  /** Like `Budget!A1:B3`. */
  cells?: string;
}

export interface NoteTarget {
  address: Address;
  /** Empty for a whole page or slide. */
  quote: string;
  /** Set if only the start of the text is in the quote. */
  isCut?: boolean;
  /** Set if the text cannot be looked up in the next version, as on scanned pages. */
  isUncertain?: boolean;
  /** What the page needs to find the text again. */
  source?: unknown;
}

export interface NoteLabels {
  addNote: string;
  addNoteHint: string;
  notePlaceholder: string;
  add: string;
  cancel: string;
}

/** Longer texts would bury the note. The agent can read the rest in the file. */
const MAX_QUOTE = 2000;
export function cutQuote(text: string): Pick<NoteTarget, "quote" | "isCut"> {
  const quote = text.replace(/\u00a0/g, " ").replace(/[ \t]+$/gm, "").replace(/\n{2,}/g, "\n").trim();
  return quote.length > MAX_QUOTE ? { quote: `${quote.slice(0, MAX_QUOTE)}…`, isCut: true } : { quote };
}

/** An A1 reference. Without rows or columns, it covers all of them. */
export function cellsAddress(sheet: string, { top, bottom, left, right }: {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}): string {
  const name = /^[\p{L}_][\p{L}\p{N}_]*$/u.test(sheet) ? sheet : `'${sheet.replace(/'/g, "''")}'`;
  const from = `${left ? columnName(left) : ""}${top ?? ""}`;
  const to = `${right ? columnName(right) : ""}${bottom ?? ""}`;
  return from ? `${name}!${from === to && left && top ? from : `${from}:${to}`}` : name;
}

export function columnName(column: number): string {
  let letters = "";
  for (let rest = column; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
  }
  return letters;
}

/**
 * Lets someone write a note about what is selected. A button in `bar` is always there, which also
 * works where a long press selects text. Another one appears beside selected text, unless
 * `hasOwnButton` says that the page has one there.
 */
export function createNotes({ bar, holder, labels, targetOf, placeOf, mark, add, hasOwnButton }: {
  bar: HTMLElement;
  /** Where the form goes, below the document. */
  holder: HTMLElement;
  labels: NoteLabels;
  /** What is selected, or otherwise the page in view. */
  targetOf(): NoteTarget | undefined;
  /** How people call the place. */
  placeOf(address: Address): string;
  /** Keeps the selected text visible while someone writes, and stops that. */
  mark(isWriting: boolean): void;
  add(note: NoteTarget & { text: string }): void;
  hasOwnButton?(): boolean;
}) {
  addStyle();
  let form: HTMLElement | undefined;
  // A new version of the document removes the selection.
  let selected: NoteTarget | undefined;
  const near = button("near-selection", labels.addNoteHint, labels.addNote, () => open(selected));
  near.hidden = true;
  // Pressing it must not remove the selection.
  near.onpointerdown = (event) => event.preventDefault();
  const always = button("add-note", labels.addNoteHint, labels.addNote, () => (form ? close() : open()));
  // Phones have room for the icon only.
  always.replaceChildren(icon("pencil"), element("span", "", labels.addNote));
  always.onpointerdown = (event) => event.preventDefault();
  bar.append(always);
  document.body.append(near);

  function close() {
    if (form) mark(false);
    form?.remove();
    form = undefined;
  }
  function open(target = targetOf()) {
    close();
    near.hidden = true;
    if (!target) return;
    mark(true);
    const text = element("textarea", "");
    text.rows = 2;
    text.placeholder = labels.notePlaceholder;
    text.setAttribute("aria-label", labels.notePlaceholder);
    const send = () => {
      if (!text.value.trim()) return text.focus();
      close();
      getSelection()?.removeAllRanges();
      add({ ...target, text: text.value.trim() });
    };
    text.onkeydown = (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape") close();
      // On phones, Enter has to start a new line.
      else if (event.key === "Enter" && !event.shiftKey && !matchMedia("(pointer: coarse)").matches) {
        event.preventDefault();
        send();
      }
    };
    const quote = element("div", "quote", target.quote);
    quote.hidden = !target.quote;
    form = element("div", "note-form",
      element("div", "note-place", placeOf(target.address)),
      quote,
      text,
      element("div", "note-buttons",
        button("", labels.cancel, labels.cancel, close),
        button("main", labels.add, labels.add, send)));
    holder.append(form);
    text.focus();
  }

  let timer = 0;
  document.addEventListener("selectionchange", () => {
    clearTimeout(timer);
    near.hidden = true;
    timer = window.setTimeout(() => {
      const selection = getSelection();
      if (form || hasOwnButton?.() || !selection || selection.isCollapsed || !selection.rangeCount) return;
      selected = targetOf();
      if (!selected?.quote) return;
      const rects = [...selection.getRangeAt(0).getClientRects()].filter(({ width }) => width);
      const last = rects.reduce<DOMRect | undefined>((low, rect) => (!low || rect.bottom > low.bottom ? rect : low), undefined);
      if (!last || last.bottom < 0 || last.top > innerHeight) return;
      near.hidden = false;
      // Phones show their own menu above the selection.
      near.style.top = `${Math.min(innerHeight - near.offsetHeight - 8, last.bottom + 8)}px`;
      near.style.left = `${Math.max(8, Math.min(innerWidth - near.offsetWidth - 8, last.right - near.offsetWidth / 2))}px`;
    }, 250);
  });
  addEventListener("scroll", () => { near.hidden = true; }, { capture: true, passive: true });
  return { open, close };
}
