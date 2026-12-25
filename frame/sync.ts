import { type Merged, mergeLines, resolve, type Choice } from "./markdown/merge";
import { decodeText, encodeText, type Encoding, type Format } from "./text-file";

export type Status = "saved" | "saving" | "failed" | "conflict" | "deleted" | "unencodable";

export interface SyncHooks {
  getText(): string;
  /** Shows a text that came from the file. */
  setText(text: string, isUndoable: boolean): void;
  /** Starts the editor with its first text. */
  start(text: string): void;
  /** `detail` is the reason of a failure, or the letters that the encoding does not have. */
  onStatus(status: Status, detail?: string): void;
  onUnreadable(): void;
  post(message: Record<string, unknown>): void;
}

const DELAY = 150;

/**
 * Keeps the text in the editor and the file together. The app around the frame writes the file,
 * and only if nobody else did since it was read. Every version of the file that arrives starts a
 * new epoch, and texts from older ones are never written.
 */
export class Sync {
  private format: Format | null = null;
  /** The encoding that the file has now. */
  private stored: Encoding = "utf-8";
  /** What the file held when it was last read or written here. Both sides changed since then. */
  private base = "";
  /** The file's version while the user has to choose. */
  private theirs: string | null = null;
  private epoch = 0;
  private sequence = 0;
  private readonly sent = new Map<number, string>();
  private timer = 0;
  private isWaiting = false;
  private isGone = false;
  /** The user changed something that is not known to be in the file. */
  private isUnsaved = false;

  constructor(private readonly hooks: SyncHooks) {}

  get isConflict(): boolean {
    return this.theirs !== null;
  }

  /** A text that could not be saved before the tab was closed, and what it was based on. */
  restore(draft: { base: string; mine: string }): void {
    this.base = draft.base;
    this.hooks.start(draft.mine);
    this.isWaiting = true;
  }

  /** A version of the file. */
  receive(bytes: Uint8Array, epoch: number): void {
    const isFirst = this.format === null;
    const file = decodeText(bytes);
    if (!file) return this.hooks.onUnreadable();
    this.epoch = epoch;
    this.isGone = false;
    this.sent.clear();
    this.format = file.format;
    this.stored = file.format.encoding;
    if (isFirst && !this.isWaiting) {
      this.base = file.text;
      this.hooks.start(file.text);
      this.hooks.onStatus("saved");
      return;
    }
    const mine = this.hooks.getText();
    if (mine === this.base || mine === file.text) {
      this.take(file.text, file.text);
      return;
    }
    const merged = mergeLines(mine, this.base, file.text);
    if (merged.conflicts) {
      this.theirs = file.text;
      this.hooks.onStatus("conflict");
      this.keepDraft(mine);
      return;
    }
    this.take(file.text, resolve(merged, "mine"));
  }

  private take(theirs: string, text: string, isUndoable = false): void {
    this.base = theirs;
    this.theirs = null;
    this.isWaiting = false;
    if (text !== this.hooks.getText()) this.hooks.setText(text, isUndoable);
    this.send();
  }

  /** The two versions as they are now, for the user to compare. */
  compare(): Merged | null {
    return this.theirs === null ? null : mergeLines(this.hooks.getText(), this.base, this.theirs);
  }

  choose(choice: Choice): void {
    const merged = this.compare();
    if (merged && this.theirs !== null) this.take(this.theirs, resolve(merged, choice), true);
  }

  /** The user changed something. */
  edited(): void {
    this.isUnsaved = true;
    if (this.isConflict) {
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.keepDraft(this.hooks.getText()), 1000);
      return;
    }
    this.hooks.post({ type: "changed" });
    this.hooks.onStatus("saving");
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.send(), DELAY);
  }

  /** Saves what was typed last without waiting, for a tab that may be closed now. */
  hurry(): void {
    if (this.isUnsaved) this.send(true);
  }

  /** Hands the current text to the app now. */
  send(isNow = false): void {
    clearTimeout(this.timer);
    this.timer = 0;
    const text = this.hooks.getText();
    if (!this.format || this.isConflict) {
      if (this.isConflict || this.isWaiting) this.keepDraft(text);
      return;
    }
    const { bytes, missing } = encodeText(text, this.format, this.base);
    if (!bytes) {
      this.hooks.onStatus("unencodable", missing.slice(0, 10).join(" "));
      this.keepDraft(text);
      return;
    }
    if (text === this.base && this.stored === this.format.encoding && !this.isGone) {
      this.isUnsaved = false;
      this.hooks.post({ type: "unchanged", epoch: this.epoch });
      this.hooks.onStatus("saved");
      return;
    }
    this.sequence += 1;
    this.sent.set(this.sequence, text);
    for (const old of this.sent.keys()) if (old < this.sequence - 20) this.sent.delete(old);
    this.hooks.onStatus("saving");
    const { epoch, sequence } = this;
    this.hooks.post({ type: "text", epoch, sequence, data: toBase64(bytes), isNow });
  }

  /** The app wrote a text that was sent. */
  saved(sequence: number, epoch: number): void {
    const text = this.sent.get(sequence);
    if (epoch !== this.epoch || text === undefined) return;
    this.format = this.format && { ...this.format, breaks: this.breaksOf(text) };
    this.base = text;
    this.stored = this.format?.encoding ?? this.stored;
    if (sequence !== this.sequence || this.hooks.getText() !== text) return;
    this.isUnsaved = false;
    this.hooks.onStatus("saved");
  }

  /** The line breaks of the file as it is now, for a file with several kinds. */
  private breaksOf(text: string): Format["breaks"] {
    if (!this.format || typeof this.format.breaks === "string") return this.format?.breaks ?? "\n";
    const { bytes } = encodeText(text, { ...this.format, encoding: "utf-8", hasMark: false }, this.base);
    const raw = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes ?? new Uint8Array());
    return raw.match(/\r\n|\r|\n/g) ?? this.format.breaks;
  }

  /** Stores the file as UTF-8 from now on, because its encoding does not have some letters. */
  useUnicode(): void {
    if (!this.format) return;
    this.format = { ...this.format, encoding: "utf-8" };
    this.send();
  }

  /** Creates the file again after somebody deleted it. */
  createAgain(): void {
    this.isGone = true;
    this.hooks.post({ type: "restore" });
    this.send(true);
  }

  /** The app could not write the file. It tries again on its own. */
  failed(reason: string): void {
    // Without a text, there is nothing to save.
    if (!this.format) return;
    if (!this.isConflict) this.hooks.onStatus("failed", reason);
    this.keepDraft(this.hooks.getText());
  }

  private keepDraft(mine: string): void {
    this.hooks.post({ type: "draft", base: this.base, mine });
  }
}

export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(text);
}

export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
