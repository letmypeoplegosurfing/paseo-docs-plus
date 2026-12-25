import assert from "node:assert/strict";
import { test } from "node:test";
import { fromBase64, type Status, Sync, toBase64 } from "../frame/sync";
import { randomFrom } from "./random";

Object.assign(globalThis, { window: globalThis });
const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

/** A file, an editor for it, and the app between them, which works as `client/text-panel.tsx`. */
class World {
  text = "";
  file: Uint8Array;
  epoch = 0;
  status: Status = "saved";
  detail = "";
  writes = 0;
  draft: { base: string; mine: string } | null = null;
  isOnline = true;
  /** What the app knows of the file, to refuse writing over other changes. */
  known: Uint8Array | null = null;
  readonly sync: Sync;

  constructor(file: Uint8Array | string) {
    this.file = typeof file === "string" ? encode(file) : file;
    this.sync = new Sync({
      getText: () => this.text,
      start: (text) => (this.text = text),
      setText: (text) => (this.text = text),
      onStatus: (status, detail = "") => {
        this.status = status;
        this.detail = detail;
      },
      onUnreadable: () => assert.fail("unreadable"),
      post: (message) => {
        if (message.type === "draft") this.draft = message as unknown as { base: string; mine: string };
        if (message.type === "text") this.write(message as unknown as { epoch: number; sequence: number; data: string });
      },
    });
  }

  write({ epoch, sequence, data }: { epoch: number; sequence: number; data: string }): void {
    if (epoch !== this.epoch || !this.isOnline) return;
    if (this.known !== this.file) return this.read();
    this.file = this.known = fromBase64(data);
    this.writes += 1;
    this.sync.saved(sequence, epoch);
  }

  read(): void {
    this.epoch += 1;
    this.known = this.file;
    this.sync.receive(this.file, this.epoch);
  }

  type(change: (text: string) => string): void {
    this.text = change(this.text);
    this.sync.edited();
  }
}

test("opening writes nothing, and neither does an edit that is taken back", () => {
  const world = new World("a\nb\n");
  world.read();
  world.sync.send(true);
  world.type((text) => `${text}c`);
  world.type((text) => text.slice(0, -1));
  world.sync.send(true);
  assert.equal(world.writes, 0);
  assert.equal(world.status, "saved");
});

test("changes in different places are combined", () => {
  const world = new World("one\n\ntwo\n\nthree\n");
  world.read();
  world.type((text) => text.replace("one", "one mine"));
  world.file = encode("one\n\ntwo\n\nthree theirs\n");
  world.sync.send();
  assert.equal(decode(world.file), "one mine\n\ntwo\n\nthree theirs\n");
  assert.equal(world.text, decode(world.file));
  assert.equal(world.status, "saved");
});

test("nothing is written over a change in the same place before the user chooses", () => {
  for (const [choice, wanted] of [
    ["mine", "one mine\n\ntwo\n"],
    ["theirs", "one theirs\n\ntwo\n"],
    ["both", "one mine\n\none theirs\n\ntwo\n"],
  ] as const) {
    const world = new World("one\n\ntwo\n");
    world.read();
    world.type((text) => text.replace("one", "one mine"));
    world.file = encode("one theirs\n\ntwo\n");
    world.sync.send();
    assert.equal(world.status, "conflict");
    world.type((text) => text.replace("two", "two"));
    world.sync.send(true);
    assert.equal(decode(world.file), "one theirs\n\ntwo\n");
    assert.deepEqual([world.draft?.base, world.draft?.mine], ["one\n\ntwo\n", "one mine\n\ntwo\n"]);
    world.sync.choose(choice);
    assert.equal(decode(world.file), wanted);
    assert.equal(world.status, "saved");
  }
});

test("a text that was not saved comes back, and is combined with the file as it is then", () => {
  const world = new World("one\n\ntwo\n\nchanged since\n");
  world.sync.restore({ base: "one\n\ntwo\n\nthree\n", mine: "one mine\n\ntwo\n\nthree\n" });
  assert.equal(world.text, "one mine\n\ntwo\n\nthree\n");
  world.read();
  assert.equal(decode(world.file), "one mine\n\ntwo\n\nchanged since\n");
});

test("a restored text that is in the file already is not written again", () => {
  const world = new World("mine\n");
  world.sync.restore({ base: "old\n", mine: "mine\n" });
  world.read();
  assert.equal(world.writes, 0);
  assert.equal(world.status, "saved");
});

test("line endings, marks and encodings stay", () => {
  const world = new World(encode("\ufeffa\r\nb\nc\r\n"));
  world.read();
  world.type((text) => text.replace("b", "b!"));
  world.sync.send();
  assert.equal(decode(world.file), "\ufeffa\r\nb!\nc\r\n");
  world.type((text) => text.replace("c", "c\nd"));
  world.sync.send();
  assert.equal(decode(world.file), "\ufeffa\r\nb!\nc\r\nd\r\n");
});

test("letters that the encoding does not have wait for a choice", () => {
  // "가나" in CP949.
  const world = new World(Uint8Array.of(0xb0, 0xa1, 0xb3, 0xaa, 0x0a));
  world.read();
  assert.equal(world.text, "가나\n");
  world.type(() => "가나 다\n");
  world.sync.send();
  assert.deepEqual([...world.file], [0xb0, 0xa1, 0xb3, 0xaa, 0x20, 0xb4, 0xd9, 0x0a]);
  world.type(() => "가나 😀\n");
  world.sync.send();
  assert.equal(world.status, "unencodable");
  assert.equal(world.detail, "😀");
  assert.equal(world.writes, 1);
  world.sync.useUnicode();
  assert.equal(decode(world.file), "가나 😀\n");
});

test("nobody's lines get lost when both sides go on changing the file", () => {
  let conflicts = 0;
  for (let seed = 1; seed <= 300; seed += 1) {
    const random = randomFrom(seed * 104729);
    const world = new World(Array.from({ length: 30 }, (_, index) => `line ${index}`).join("\n\n"));
    world.read();
    const added = new Set<string>();
    const insert = (text: string, word: string) => {
      added.add(word);
      const lines = text.split("\n");
      lines.splice(random(lines.length), 0, "", word, "");
      return lines.join("\n");
    };
    for (let round = 0; round < 12; round += 1) {
      const kind = random(5);
      if (kind === 0) world.file = encode(insert(decode(world.file), `theirs-${seed}-${round}`));
      if (kind === 1) world.isOnline = !world.isOnline;
      if (kind >= 2) world.type((text) => insert(text, `mine-${seed}-${round}`));
      if (random(3) === 0) world.sync.send();
      if (random(4) === 0 && world.known !== world.file) world.read();
      if (world.status === "conflict") {
        conflicts += 1;
        world.sync.choose("both");
      }
    }
    world.isOnline = true;
    if (world.known !== world.file) world.read();
    if (world.status === "conflict") world.sync.choose("both");
    world.sync.send(true);
    if (world.known !== world.file) world.read();
    if (world.status === "conflict") world.sync.choose("both");
    const final = decode(world.file);
    assert.equal(final, world.text);
    for (const word of added) assert.ok(final.includes(word), `${word} in seed ${seed}`);
  }
  assert.ok(conflicts > 0);
});

test("bytes survive the way through messages", () => {
  const bytes = Uint8Array.from({ length: 100_000 }, (_, index) => (index * 31) % 256);
  assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
});
