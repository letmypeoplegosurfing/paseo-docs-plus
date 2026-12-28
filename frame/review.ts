import { createChangeList, type Tick } from "../viewer/change-list";
import { squash } from "../viewer/compare";
import { type Address, createNotes, cutQuote, type NoteTarget } from "../viewer/notes";
import { createPopup } from "../viewer/popup";
import { button } from "../viewer/style";
import { compareLines, type Found, isTooLarge, type Mark, marksOf, readLines, Series, type TextLine } from "./changes";
import { h, isTouch } from "../viewer/dom";
import type { Env } from "./editor/env";
import type { Surface } from "./surface";

export interface ReviewOptions {
  t: Env["t"];
  /** Holds the scroller of the surface. */
  main: HTMLElement;
  /** Where the buttons go. */
  changesBar: HTMLElement;
  notesBar: HTMLElement;
  /** The lines as they look when the text is shown as a page. */
  pageLines(): TextLine[];
  post(message: Record<string, unknown>): void;
}

interface Note extends NoteTarget {
  id: number;
}

/** Longer texts are only looked up by their start. */
const MAX_SOURCE = 4000;

const pause = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

/** Shows what somebody else changed in the text, and collects notes about it. */
export class Review {
  isFollowing = false;
  private readonly series = new Series();
  private readonly popup = createPopup();
  private readonly marks = h("div", { class: "old-marks" });
  private readonly list;
  private readonly noteForm;
  private readonly resizes = new ResizeObserver(() => this.layOut());
  private surface!: Surface;
  private scroller!: HTMLElement;
  private changes: Found[] = [];
  /** The changes that still have a mark, in the order of the list. */
  private listed: number[] = [];
  private notes: Note[] = [];
  private missing = "[]";
  /** Where the next comparison looks for the newest change. */
  private isNew = false;
  private cost = 0;
  private turn = 0;
  private compareTimer = 0;
  private tickTimer = 0;
  private noteTimer = 0;
  private frame = 0;
  private drawnAt = 0;

  constructor(private readonly options: ReviewOptions) {
    const { t, main, changesBar, notesBar } = options;
    const label = (key: string) => t(key);
    this.list = createChangeList({
      bar: changesBar,
      scroller: main,
      labels: { previousChange: label("previousChange"), nextChange: label("nextChange"), notCompared: label("notCompared") },
      heightOf: () => main.clientHeight,
      insetOf: () => (this.scroller ? this.scroller.offsetWidth - this.scroller.clientWidth : 0),
      show: (index) => void this.show(index, true),
      // Alt with an arrow moves the cursor or the line.
      keys: {
        previous: "Shift+F7",
        next: "F7",
        directionOf: ({ key, shiftKey, altKey, ctrlKey, metaKey }) =>
          key !== "F7" || altKey || ctrlKey || metaKey ? undefined : shiftKey ? -1 : 1,
      },
    });
    this.noteForm = createNotes({
      bar: notesBar,
      holder: document.body,
      labels: {
        addNote: label("addNote"),
        addNoteHint: label("addNoteHint"),
        notePlaceholder: label("notePlaceholder"),
        add: label("add"),
        cancel: label("cancel"),
      },
      targetOf: () => this.targetOf(),
      placeOf: (address) => this.placeOf(address),
      mark: (isWriting) => this.markNoted(isWriting),
      add: (note) => {
        this.surface.clearSelection();
        options.post({ type: "note", note: { ...note, place: this.placeOf(note.address) } });
      },
      hasOwnButton: () => this.surface.hasNoteButton(),
    });
    // The text keeps the focus.
    this.marks.addEventListener("pointerdown", (event) => event.preventDefault());
    this.marks.addEventListener("mousedown", (event) => event.preventDefault());
    // Tables scroll on their own.
    main.addEventListener("scroll", ({ target }) => {
      const isFar = Math.abs(this.scroller.scrollTop - this.drawnAt) > this.scroller.clientHeight / 2;
      if (target !== this.scroller || isFar) this.drawLater();
    }, { capture: true, passive: true });
  }

  /** Goes on with another view of the text. */
  attach(surface: Surface, scroller: HTMLElement): void {
    this.surface = surface;
    this.scroller = scroller;
    scroller.append(this.marks);
    this.resizes.disconnect();
    this.resizes.observe(scroller);
    const page = scroller.querySelector(".page");
    if (page) this.resizes.observe(page);
    this.compareLater(0);
  }

  /** The view goes away. */
  detach(): void {
    this.popup.hide();
    if (this.surface) this.noteForm.close();
  }

  /** Somebody else turned `before` into `after`. */
  update(before: string, after: string): void {
    this.series.add(before, after, Date.now());
    this.isNew = true;
    // While a program writes a large file again and again, the page has to stay usable.
    this.compareLater(Math.min(3000, this.cost * 2));
  }

  /** The text or its marks are not where they were. */
  changed(): void {
    if (!this.surface) return;
    const alive = new Set(this.surface.marks.map(({ change }) => change));
    if (this.listed.some((change) => !alive.has(change))) {
      const current = this.listed[this.list.current];
      this.listed = this.listed.filter((change) => alive.has(change));
      this.list.set(this.ticks());
      this.list.select(this.listed.indexOf(current));
      this.popup.hide();
    }
    this.layOut();
    this.checkNotesLater();
  }

  startNote(): void {
    this.noteForm.open();
  }

  setNotes(notes: Note[]): void {
    this.notes = notes;
    this.missing = "";
    this.checkNotes();
  }

  follow(isFollowing: boolean): void {
    this.isFollowing = isFollowing;
    if (isFollowing && this.list.current < 0) this.list.step(1);
  }

  // Changes

  private compareLater(time: number): void {
    clearTimeout(this.compareTimer);
    this.compareTimer = window.setTimeout(() => this.compare(), time);
  }

  private compare(): void {
    const { surface, series, list } = this;
    if (surface.isComposing) return this.compareLater(300);
    const start = performance.now();
    const text = surface.getText();
    const base = series.baseOf(text);
    const noted = surface.marks.filter(({ kind }) => kind === "noted");
    this.popup.hide();
    const isLarge = base !== null && (isTooLarge(text) || isTooLarge(base));
    let marks: Mark[] = [];
    this.changes = [];
    if (base !== null && base !== text && !isLarge) {
      const lines = surface.lines();
      this.changes = compareLines(surface.lines(base), lines);
      marks = marksOf(this.changes, lines);
    }
    const alive = new Set(marks.map(({ change }) => change));
    this.listed = this.changes.flatMap((_, index) => (alive.has(index) ? [index] : []));
    const newest = this.isNew ? this.nearest(marks, surface.changedAt) : -1;
    const { isNew } = this;
    this.isNew = false;
    const current = !isNew ? Math.min(list.current, this.listed.length - 1) : this.isFollowing ? newest : -1;
    surface.setMarks([...marks, ...noted], this.listed[current] ?? -1);
    if (isLarge) list.setTooLarge();
    else {
      list.set(this.ticks());
      list.select(current);
    }
    this.layOut();
    this.checkNotes();
    this.cost = performance.now() - start;
    if (isNew && current >= 0) void this.show(current, false);
  }

  /** Which entry of the list has the mark that is nearest to a place. */
  private nearest(marks: readonly Mark[], place: number): number {
    let found = -1;
    let least = Infinity;
    for (const { change, from, to } of marks) {
      const distance = Math.max(from - place, place - Math.max(from, to - 1), 0);
      if (distance >= least) continue;
      least = distance;
      found = change;
    }
    return this.listed.indexOf(found);
  }

  /** Where a change is, or where its old text or place was. */
  private markOf(change: number, kind?: "old" | "from"): Mark | undefined {
    const own = this.surface.marks.filter((mark) => mark.change === change);
    return kind ? own.find((mark) => mark.kind === kind) : (own.find((mark) => mark.kind === "added" || mark.kind === "moved") ?? own[0]);
  }

  private ticks(): Tick[] {
    const { scrollHeight } = this.scroller;
    const places = new Map<number, number>();
    for (const { change, from } of this.surface.marks) if (!places.has(change)) places.set(change, from);
    return this.listed.map((change) => {
      const at = this.surface.topOf(places.get(change) ?? 0) / Math.max(1, scrollHeight);
      return { kind: this.changes[change].kind, at: Math.min(1, Math.max(0, at)) };
    });
  }

  private layOut(): void {
    this.drawLater();
    clearTimeout(this.tickTimer);
    if (this.listed.length) this.tickTimer = window.setTimeout(() => this.list.move(this.ticks()), 200);
  }

  private drawLater(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  /** Draws the marks for what is not in the text any more. They lie over it, not in it. */
  private draw(): void {
    const { surface, scroller } = this;
    this.drawnAt = scroller.scrollTop;
    const all = surface.marks.filter(({ kind }) => kind === "old" || kind === "from");
    if (!all.length) return this.marks.replaceChildren();
    const { from, to } = surface.inView(scroller.clientHeight);
    const box = scroller.getBoundingClientRect();
    const drawn = all.flatMap((mark) => {
      const rect = mark.from >= from && mark.from <= to ? this.rectOf(mark) : null;
      if (!rect) return [];
      const kind = mark.kind as "old" | "from";
      const element = button(`old-mark${kind === "from" ? " moved" : ""}`, this.titleOf(mark.change, kind), "", () => this.openPopup(mark.change, kind));
      Object.assign(element.style, {
        left: `${rect.left - box.left + scroller.scrollLeft}px`,
        top: `${rect.top - box.top + scroller.scrollTop}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      });
      return [element];
    });
    this.marks.replaceChildren(...drawn);
  }

  private rectOf(mark: Mark): DOMRect | null {
    const rect = this.surface.rectOf(mark);
    if (!rect) return null;
    // A line of its own was above this one.
    if (mark.isAbove) return new DOMRect(rect.left, rect.top - 2, 24, 3);
    return new DOMRect(rect.left - (mark.isAfter ? 0 : 3), rect.top, 3, rect.height);
  }

  private titleOf(change: number, kind: "old" | "from"): string {
    const { t } = this.options;
    if (kind === "from") return t("movedElsewhere");
    const { kind: name, from } = this.changes[change];
    return t(from ? "movedFromElsewhere" : name === "deleted" ? "deletedText" : "textBefore");
  }

  private openPopup(change: number, kind: "old" | "from"): void {
    const found = this.changes[change];
    if (!found) return;
    const isOldPlace = kind === "from";
    // What moved has no mark for its old text, so this is beside the text itself.
    const anchor = () => {
      const mark = this.markOf(change, kind) ?? this.markOf(change);
      return (mark && this.rectOf(mark)) ?? undefined;
    };
    this.popup.show(anchor, {
      title: this.titleOf(change, kind),
      old: found.old,
      action: found.from && {
        label: this.options.t("goThere"),
        run: () => {
          const index = this.listed.indexOf(change);
          this.list.select(index);
          if (isOldPlace) void this.show(index, true);
          else void this.reveal(() => this.markOf(change, "from"));
        },
      },
    });
  }

  private async show(index: number, isAsked: boolean): Promise<void> {
    const change = this.listed[index];
    if (change === undefined) return;
    this.surface.setMarks(null, change);
    this.popup.hide();
    if (!(await this.reveal(() => this.markOf(change)))) return;
    const { old, from } = this.changes[change];
    if (isAsked && (old !== undefined || from)) this.openPopup(change, "old");
  }

  /** Scrolls to a mark. False if someone wanted to go elsewhere meanwhile. */
  private async reveal(find: () => Mark | undefined): Promise<boolean> {
    this.turn += 1;
    const { turn, surface, scroller } = this;
    const mark = find();
    if (!mark) return false;
    surface.open(mark.from);
    // Text that was out of sight can turn out to have another height.
    for (let round = 0; round < 6; round += 1) {
      const found = find();
      if (!found || turn !== this.turn || surface !== this.surface) return false;
      const rect = surface.rectOf(found);
      const view = scroller.getBoundingClientRect();
      if (rect && rect.top >= view.top + 20 && rect.bottom <= view.bottom - 20) break;
      const top = rect ? rect.top - view.top + scroller.scrollTop : surface.topOf(found.from);
      const before = scroller.scrollTop;
      scroller.scrollTop = top - view.height / 3;
      if (rect && scroller.scrollTop === before) break;
      await pause(30);
    }
    return turn === this.turn;
  }

  // Notes

  private targetOf(): NoteTarget | undefined {
    const { surface } = this;
    const lines = surface.lines();
    const parts = surface.selected().flatMap((span) => readLines(lines, span.from, span.to) ?? []);
    if (!parts.length) {
      const { from, to } = surface.inView();
      return { address: { lines: surface.linesAt({ from, to: Math.max(from, to - 1) }), heading: surface.headingAbove(from) }, quote: "" };
    }
    const texts = parts.flatMap((part) => part.texts);
    const span = { from: Math.min(...parts.map(({ first }) => first)), to: Math.max(...parts.map(({ last }) => last)) };
    const source: string[] = [];
    let length = 0;
    for (const text of texts) {
      if (length >= MAX_SOURCE) break;
      const letters = squash(text).slice(0, MAX_SOURCE - length);
      length += letters.length;
      if (letters) source.push(letters);
    }
    return {
      address: { lines: surface.linesAt(span), heading: surface.headingAbove(span.from)?.slice(0, 100) },
      ...cutQuote(texts.join("\n")),
      source,
    };
  }

  private placeOf({ lines: [first, last] = [1, 1] }: Address): string {
    const { t } = this.options;
    return first === last ? t("onLine", { line: first }) : t("onLines", { first, last });
  }

  /** Keeps the selected text visible while the form has the focus. */
  private markNoted(isWriting: boolean): void {
    const { surface } = this;
    const others = surface.marks.filter(({ kind }) => kind !== "noted");
    const noted = isWriting ? surface.selected().map((span): Mark => ({ change: -1, kind: "noted", ...span })) : [];
    surface.setMarks([...others, ...noted], this.listed[this.list.current] ?? -1);
    // On phones, that would open the keyboard.
    if (!isWriting && !isTouch) surface.focus();
  }

  private checkNotesLater(): void {
    clearTimeout(this.noteTimer);
    if (this.notes.length) this.noteTimer = window.setTimeout(() => this.checkNotes(), 1000);
  }

  /** Tells which notes are about text that the document does not have any more. */
  private checkNotes(): void {
    const quoted = this.notes.filter(({ quote, source }) => quote && Array.isArray(source));
    if (!quoted.length || !this.surface) return;
    const written = squash(this.surface.getText());
    let page: string | undefined;
    const hasPart = (part: string) => {
      if (written.includes(part)) return true;
      page ??= this.options.pageLines().map(({ text }) => squash(text)).join("\n");
      return page.includes(part);
    };
    const ids = quoted.filter(({ source }) => !(source as string[]).every(hasPart)).map(({ id }) => id);
    if (JSON.stringify(ids) === this.missing) return;
    this.missing = JSON.stringify(ids);
    this.options.post({ type: "missing", ids });
  }
}
