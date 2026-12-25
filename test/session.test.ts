import assert from "node:assert/strict";
import { test } from "node:test";
import { PluginFileConflictError, PluginFileDeletedError, type PluginFile } from "@getpaseo/plugin/client";
import { type Draft, fromBase64, TextSession } from "../client/text-session";
import { collector, type Message } from "../frame/host";
import { type Status, Sync } from "../frame/sync";
import { decodeText } from "../frame/text-file";
import { randomFrom } from "./random";

Object.assign(globalThis, { window: globalThis });
const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array | null) => new TextDecoder().decode(bytes ?? new Uint8Array());
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A file with the rules of Paseo's handle: writing needs the version that was read last. */
class Disk {
  bytes: Uint8Array | null;
  base: Uint8Array | null = null;
  isOnline = true;
  writes = 0;
  /** Paseo reads and writes one after another. */
  private queue: Promise<void> = Promise.resolve();
  private listener: Parameters<PluginFile["watch"]>[0] | null = null;

  constructor(text: string) {
    this.bytes = encode(text);
  }

  readonly file = {
    readBytes: async () => {
      await this.queue;
      await settle();
      if (!this.isOnline) throw new Error("offline");
      if (!this.bytes) throw new Error("missing");
      this.base = this.bytes;
      return this.bytes;
    },
    writeBytes: (bytes: Uint8Array) => {
      const written = this.queue.then(() => this.write(bytes));
      this.queue = written.catch(() => {});
      return written;
    },
    watch: (listener: Parameters<PluginFile["watch"]>[0]) => {
      this.listener = listener;
      return () => (this.listener = null);
    },
  } as unknown as PluginFile;

  private async write(bytes: Uint8Array): Promise<void> {
    await settle();
    if (!this.isOnline) throw new Error("offline");
    if (!this.bytes) throw new PluginFileDeletedError();
    if (this.base !== this.bytes) throw new PluginFileConflictError();
    this.bytes = this.base = bytes;
    this.writes += 1;
  }

  /** What another program does. */
  change(text: string | null, isNoticed = true): void {
    this.bytes = text === null ? null : encode(text);
    if (isNoticed) this.listener?.({ type: text === null ? "deleted" : "changed" });
  }
}

/** One open tab: the session on the side of the app, and the frame with its text. */
class Tab {
  text = "";
  status: Status = "saved";
  isModified = false;
  isOpen = true;
  readonly session: TextSession;
  readonly sync: Sync;

  constructor(
    readonly disk: Disk,
    readonly store: { draft: Draft | null } = { draft: null },
  ) {
    const receive = collector();
    this.sync = new Sync({
      getText: () => this.text,
      start: (text) => (this.text = text),
      setText: (text) => (this.text = text),
      onStatus: (status) => (this.status = status),
      onUnreadable: () => assert.fail("unreadable"),
      post: (message) => {
        if (this.isOpen) this.session.receive(message);
      },
    });
    const { draft } = store;
    if (draft) {
      const read = (data: string) => decodeText(fromBase64(data) as Uint8Array<ArrayBuffer>)?.text ?? "";
      this.sync.restore("mine" in draft ? draft : { base: read(draft.baseData), mine: read(draft.mineData) });
    }
    this.session = new TextSession(
      {
        file: disk.file,
        post: (message) => {
          if (!this.isOpen) return;
          if (message.type === "file") {
            const bytes = receive(message as Message);
            if (bytes) this.sync.receive(bytes, message.epoch as number);
          } else if (message.type === "saved") this.sync.saved(message.sequence as number, message.epoch as number);
          else if (message.type === "failed") this.sync.failed(message.reason as string);
          else if (message.type === "deleted") this.status = "deleted";
        },
        setModified: (isModified) => (this.isModified = isModified),
        keepDraft: (next) => (store.draft = next),
        restore: async (data) => {
          if (disk.bytes) throw new Error("exists");
          disk.bytes = fromBase64(data);
        },
        onUnreadable: () => {},
      },
      draft,
    );
  }

  type(change: (text: string) => string): void {
    this.text = change(this.text);
    this.sync.edited();
  }

  async save(): Promise<void> {
    // The answer to a newer version would wait for a moment like everything that is typed.
    for (let turn = 0; turn < 2; turn += 1) {
      this.sync.send(true);
      await this.wait();
    }
  }

  async wait(): Promise<void> {
    for (let turn = 0; turn < 12; turn += 1) await settle();
  }

  close(): Promise<void> {
    this.isOpen = false;
    this.session.close();
    return this.wait();
  }
}

test("opening and closing a file writes nothing", async () => {
  const disk = new Disk("a\n\n\nb");
  const tab = new Tab(disk);
  await tab.wait();
  await tab.save();
  await tab.close();
  assert.equal(disk.writes, 0);
  assert.equal(tab.isModified, false);
});

test("a change that Paseo has not noticed yet is not written over", async () => {
  const disk = new Disk("one\n\ntwo\n");
  const tab = new Tab(disk);
  await tab.wait();
  disk.change("one\n\ntwo theirs\n", false);
  tab.type((text) => text.replace("one", "one mine"));
  assert.equal(tab.isModified, true);
  await tab.save();
  assert.equal(decode(disk.bytes), "one mine\n\ntwo theirs\n");
  assert.equal(tab.isModified, false);
});

test("closing during a conflict keeps the text for the next time", async () => {
  const disk = new Disk("one\n");
  const store = { draft: null as Draft | null };
  const tab = new Tab(disk, store);
  await tab.wait();
  disk.change("theirs\n", false);
  tab.type(() => "mine\n");
  await tab.save();
  assert.equal(tab.status, "conflict");
  await tab.close();
  assert.equal(decode(disk.bytes), "theirs\n");
  const next = new Tab(disk, store);
  await next.wait();
  assert.equal(next.text, "mine\n");
  assert.equal(next.status, "conflict");
  assert.equal(next.isModified, true);
  next.sync.choose("both");
  await next.save();
  assert.equal(decode(disk.bytes), "mine\n\ntheirs\n");
  assert.equal(store.draft, null);
});

test("closing right after typing writes, or keeps the text if that fails", async () => {
  for (const kind of ["fine", "offline", "conflict"]) {
    const disk = new Disk("one\n");
    const store = { draft: null as Draft | null };
    const tab = new Tab(disk, store);
    await tab.wait();
    if (kind === "offline") disk.isOnline = false;
    if (kind === "conflict") disk.change("other\n", false);
    tab.type(() => "mine\n");
    tab.sync.send();
    await tab.close();
    disk.isOnline = true;
    if (kind === "fine") {
      assert.equal(decode(disk.bytes), "mine\n");
      assert.equal(store.draft, null);
      continue;
    }
    assert.notEqual(decode(disk.bytes), "mine\n");
    const next = new Tab(disk, store);
    await next.wait();
    assert.equal(next.text, "mine\n", kind);
    await next.save();
    assert.equal(next.status, kind === "conflict" ? "conflict" : "saved");
    if (kind === "offline") assert.equal(decode(disk.bytes), "mine\n");
  }
});

test("a deleted file comes back only when the user wants it", async () => {
  const disk = new Disk("one\n");
  const tab = new Tab(disk);
  await tab.wait();
  disk.change(null);
  assert.equal(tab.status, "deleted");
  assert.equal(tab.isModified, true);
  tab.type((text) => `${text}two\n`);
  await tab.save();
  assert.equal(disk.bytes, null);
  assert.equal(tab.status, "deleted");
  tab.sync.createAgain();
  await tab.wait();
  assert.equal(decode(disk.bytes), "one\ntwo\n");
  tab.type((text) => `${text}three\n`);
  await tab.save();
  assert.equal(decode(disk.bytes), "one\ntwo\nthree\n");
  assert.equal(tab.isModified, false);
});

test("an unchanged text of a deleted file can be saved again, too", async () => {
  const disk = new Disk("one\n");
  const tab = new Tab(disk);
  await tab.wait();
  disk.change(null);
  tab.sync.createAgain();
  await tab.wait();
  assert.equal(decode(disk.bytes), "one\n");
  assert.equal(tab.status, "saved");
});

test("nothing gets lost while both sides write, connections fail and tabs close", async () => {
  let conflicts = 0;
  let drafts = 0;
  for (let seed = 1; seed <= 300; seed += 1) {
    const random = randomFrom(seed * 7907);
    const disk = new Disk(Array.from({ length: 12 }, (_, index) => `line ${index}`).join("\n\n"));
    const store = { draft: null as Draft | null };
    let tab = new Tab(disk, store);
    await tab.wait();
    const added = new Set<string>();
    const insert = (text: string, word: string) => {
      added.add(word);
      const lines = text.split("\n");
      lines.splice(random(lines.length), 0, "", word, "");
      return lines.join("\n");
    };
    const answer = async () => {
      if (tab.status !== "conflict") return;
      conflicts += 1;
      tab.sync.choose("both");
      await tab.save();
    };
    for (let round = 0; round < 15; round += 1) {
      const kind = random(8);
      if (kind < 3) tab.type((text) => insert(text, `mine-${seed}-${round}`));
      if (kind === 3) disk.change(insert(decode(disk.bytes), `theirs-${seed}-${round}`), random(2) === 0);
      if (kind === 4) disk.isOnline = !disk.isOnline;
      if (kind === 5) await tab.save();
      if (kind === 6) tab.sync.send();
      if (kind === 7) await answer();
      if (random(6) === 0) await tab.wait();
      if (random(12) === 0) {
        // Leaving the text makes the frame send it, see the blur event in main.ts.
        tab.sync.send();
        await tab.close();
        if (store.draft) drafts += 1;
        disk.isOnline = true;
        tab = new Tab(disk, store);
        await tab.wait();
      }
    }
    disk.isOnline = true;
    // Paseo notices every change in the end.
    disk.change(decode(disk.bytes));
    for (let turn = 0; turn < 3; turn += 1) {
      await tab.save();
      await answer();
    }
    assert.equal(decode(disk.bytes), tab.text, `seed ${seed}`);
    for (const word of added) assert.ok(tab.text.includes(word), `${word} in seed ${seed}`);
    await tab.close();
  }
  assert.ok(conflicts > 0 && drafts > 0);
});
