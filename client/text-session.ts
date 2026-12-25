import type { PluginFile } from "@getpaseo/plugin/client";
import { PluginFileConflictError, PluginFileDeletedError } from "@getpaseo/plugin/client";
import { z } from "zod";
import { toBase64 } from "./base64";

/** As long as Paseo's own editor waits. */
const SAVE_DELAY = 800;
const RETRY_DELAYS = [2_000, 5_000, 15_000, 30_000];
/** Tabs keep their state in a small store. */
const MAX_DRAFT = 500_000;
/** A message to the frame can hold 4 MB. A multiple of 4 letters is base64 that ends in between. */
const PART = 2_800_000;

/** Unsaved text and what it was based on, as text or as the bytes of a file. */
export const draftSchema = z.union([
  z.object({ base: z.string(), mine: z.string() }),
  z.object({ baseData: z.string(), mineData: z.string() }),
]);
export type Draft = z.infer<typeof draftSchema>;

const sessionMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("changed") }),
  z.object({
    type: z.literal("text"),
    epoch: z.number(),
    sequence: z.number(),
    data: z.string(),
    isNow: z.boolean(),
  }),
  z.object({ type: z.literal("unchanged"), epoch: z.number() }),
  z.object({ type: z.literal("draft"), base: z.string(), mine: z.string() }),
  z.object({ type: z.literal("restore") }),
]);

interface Text {
  sequence: number;
  data: string;
}

export interface SessionOptions {
  file: PluginFile;
  post(message: Record<string, unknown>): void;
  setModified(isModified: boolean): void;
  keepDraft(draft: Draft | null): void;
  /** Creates the file again. */
  restore(data: string): Promise<void>;
  onUnreadable(reason: string): void;
}

/** Sends something large to the frame in several messages. */
export function postParts(post: SessionOptions["post"], message: Record<string, unknown>, data: string): void {
  for (let index = 0; index === 0 || index * PART < data.length; index += 1) {
    const end = (index + 1) * PART;
    post({ ...message, index, data: data.slice(index * PART, end), last: end >= data.length });
  }
}

/**
 * Reads and writes the file for the editor in the frame, see `frame/sync.ts`. Paseo writes only
 * over the version that was read last, so nothing that somebody else wrote gets lost.
 */
export class TextSession {
  private epoch = 0;
  private pending: Text | null = null;
  /**
   * Set from reading the file until the frame answers: what the file held before, and the text
   * that was not written yet, if there is any.
   */
  private open: { base: string; mine: string | null } | null = null;
  /** The file as it was read or written last. */
  private known = "";
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retries = 0;
  private isReading = false;
  private isWriting = false;
  private isClosed = false;
  private isRestoring = false;
  private hasDraft: boolean;
  private readonly stop: () => void;

  constructor(
    private readonly options: SessionOptions,
    draft: Draft | null,
  ) {
    this.hasDraft = draft !== null;
    if (draft) options.setModified(true);
    this.stop = options.file.watch((event) => {
      if (event.type === "changed") void this.read();
      else this.tellDeleted();
    });
    void this.read();
  }

  /** Every read starts a new epoch. The frame answers with the text that belongs into the file. */
  private async read(): Promise<void> {
    clearTimeout(this.timer);
    this.epoch += 1;
    this.open ??= { base: this.known, mine: null };
    if (this.pending) this.open.mine = this.pending.data;
    this.pending = null;
    const { epoch } = this;
    let data: string;
    this.isReading = true;
    try {
      data = toBase64(await this.options.file.readBytes());
    } catch (error) {
      if (this.isClosed || epoch !== this.epoch) return;
      this.isReading = false;
      this.options.onUnreadable(reasonOf(error));
      this.options.post({ type: "failed", reason: reasonOf(error) });
      this.retry(() => void this.read());
      return;
    }
    // A newer read is on its way.
    if (this.isClosed || epoch !== this.epoch) return;
    this.isReading = false;
    this.known = data;
    this.retries = 0;
    postParts(this.options.post, { type: "file", id: "file", epoch }, data);
  }

  private tellDeleted(): void {
    // The only copy is here now.
    this.options.setModified(true);
    this.options.post({ type: "deleted" });
  }

  private retry(run: () => void): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(run, RETRY_DELAYS[Math.min(this.retries, RETRY_DELAYS.length - 1)]);
    this.retries += 1;
  }

  /** True if the message was about the text. */
  receive(value: unknown): boolean {
    const message = sessionMessage.safeParse(value).data;
    if (!message) return false;
    if (message.type === "changed") {
      this.options.setModified(true);
      return true;
    }
    if (message.type === "restore") {
      this.isRestoring = true;
      return true;
    }
    if (message.type === "draft") {
      this.options.setModified(true);
      this.keep({ base: message.base, mine: message.mine });
      if (this.open) this.open.mine = null;
      return true;
    }
    if (message.epoch !== this.epoch) {
      this.receiveEarly(message);
      return true;
    }
    this.open = null;
    if (message.type === "unchanged") {
      this.pending = null;
      this.settle();
    } else {
      this.pending = { sequence: message.sequence, data: message.data };
      clearTimeout(this.timer);
      if (message.isNow) void this.write();
      else this.timer = setTimeout(() => void this.write(), SAVE_DELAY);
    }
    return true;
  }

  /** Something the frame sent before the newest version of the file got there. */
  private receiveEarly(message: { type: "text"; data: string; isNow: boolean } | { type: "unchanged" }): void {
    if (this.open) this.open.mine = message.type === "text" ? message.data : null;
    if (message.type === "unchanged") this.keep(null);
    // Whoever saves does not want to wait for the next attempt.
    else if (message.isNow && !this.isReading) void this.read();
  }

  private async write(): Promise<void> {
    clearTimeout(this.timer);
    const { pending, epoch } = this;
    if (!pending || this.isWriting) return;
    this.isWriting = true;
    let failure: unknown = null;
    try {
      if (this.isRestoring) await this.options.restore(pending.data);
      else await this.options.file.writeBytes(fromBase64(pending.data));
    } catch (error) {
      failure = error;
    }
    this.isWriting = false;
    const isRestored = this.isRestoring;
    this.isRestoring = false;
    if (failure !== null) return this.fail(failure, pending.data);
    this.known = pending.data;
    this.retries = 0;
    if (this.pending === pending) this.pending = null;
    if (this.isClosed && !this.pending) return this.leave(null);
    if (this.pending && !isRestored) void this.write();
    // Paseo has to learn about the new file before it can write to it.
    if (isRestored && !this.isClosed) return this.read();
    this.options.post({ type: "saved", epoch, sequence: pending.sequence });
    if (!this.pending && epoch === this.epoch) this.settle();
  }

  private fail(failure: unknown, data: string): void {
    // Nobody can be asked any more, so the text waits for the next time the file is opened.
    if (this.isClosed) this.leave(this.pending?.data ?? data);
    else if (failure instanceof PluginFileConflictError) void this.read();
    else if (failure instanceof PluginFileDeletedError) this.tellDeleted();
    else {
      this.options.post({ type: "failed", reason: reasonOf(failure) });
      this.retry(() => void this.write());
    }
  }

  private settle(): void {
    this.options.setModified(false);
    this.keep(null);
  }

  private keep(draft: Draft | null): void {
    if (!draft && !this.hasDraft) return;
    const isTooLarge = draft && Object.values(draft).join("").length > MAX_DRAFT;
    this.hasDraft = Boolean(draft) && !isTooLarge;
    if (!isTooLarge) this.options.keepDraft(draft);
  }

  /** Writes what waits, for a panel that goes away. Never over somebody else's changes. */
  flush(): void {
    if (this.pending) void this.write();
  }

  close(): void {
    this.stop();
    this.isClosed = true;
    clearTimeout(this.timer);
    if (this.pending) void this.write();
    else if (this.open?.mine) this.leave(null);
  }

  /** Keeps what is not in the file yet for the next time that somebody opens it. */
  private leave(unsaved: string | null): void {
    const mineData = this.open?.mine ?? unsaved;
    this.keep(mineData === null ? null : { baseData: this.open?.base ?? this.known, mineData });
  }
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
