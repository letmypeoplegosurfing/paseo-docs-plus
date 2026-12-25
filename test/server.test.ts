import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { addImage, findFile, imageType, isPublic, readImage, resolveIn, restoreDocument, watchImages } from "../server/text";

const folder = mkdtempSync(join(tmpdir(), "docs-plus-server-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const root = join(folder, "work");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
mkdirSync(join(root, "docs"), { recursive: true });
const document = join(root, "docs/note.md");
writeFileSync(document, "# a\n");
writeFileSync(join(root, "logo.png"), PNG);
writeFileSync(join(root, "docs/한글 이름.png"), PNG);
writeFileSync(join(root, "docs/other.md"), "b");
writeFileSync(join(root, "README.md"), "c");
writeFileSync(join(root, "docs/fake.png"), "password");
writeFileSync(join(folder, "secret.png"), PNG);
symlinkSync(join(folder, "secret.png"), join(root, "docs/linked.png"));

test("addresses in documents stay in the workspace", () => {
  assert.equal(resolveIn(root, document, "../logo.png"), join(root, "logo.png"));
  assert.equal(resolveIn(root, document, "/logo.png"), join(root, "logo.png"));
  assert.equal(resolveIn(root, document, "%ED%95%9C%EA%B8%80%20%EC%9D%B4%EB%A6%84.png"), join(root, "docs/한글 이름.png"));
  assert.equal(resolveIn(root, document, "a.md#part?x"), join(root, "docs/a.md"));
  for (const address of ["../../secret.png", "%2e%2e/%2e%2e/secret.png", "a\0b", "/../secret.png/../../x", ""]) {
    if (address.startsWith("/")) continue;
    assert.throws(() => resolveIn(root, document, address), address);
  }
  // Outside of the workspace, a document only reaches its own folder.
  assert.throws(() => resolveIn(root, join(folder, "x/note.md"), "../secret.png"));
});

test("images are read only if they are images", async () => {
  const read = (source: string, isAllowed = false) => readImage(root, { document, source, isAllowed });
  assert.deepEqual(await read("../logo.png"), { type: "image/png", data: PNG.toString("base64") });
  assert.equal((await read("한글 이름.png")).type, "image/png");
  assert.equal((await read("linked.png")).type, "image/png");
  await assert.rejects(read("fake.png"), /not an image/);
  await assert.rejects(read("missing.png"), /does not exist/);
  await assert.rejects(read("."), /not an image|does not exist/);
  await assert.rejects(read("https://example.com/a.png"), /on the internet/);
  await assert.rejects(read("http://127.0.0.1/a.png", true), /not on the internet/);
  await assert.rejects(read("file:///etc/hosts", true), /does not exist/);
  await assert.rejects(read("/etc/hosts"), /does not exist/);
  await assert.rejects(read("../../secret.png"), /outside/);
  await assert.rejects(read("blob:https://a.b/c"), /Only images/);
  for (const host of ["127.0.0.1", "localhost", "[::1]", "169.254.169.254", "192.168.0.1", "[::ffff:127.0.0.1]", "0x7f.1", "2130706433"]) {
    await assert.rejects(read(`https://${host}/a.png`, true), /not on the internet/, host);
  }
});

test("images are found however their address is written", async () => {
  mkdirSync(join(root, "docs/그림".normalize("NFD")), { recursive: true });
  mkdirSync(join(root, "img"), { recursive: true });
  const files = ["docs/그림/가 나.png".normalize("NFD"), "docs/그림/다.png".normalize("NFD"), "img/50% off.png", "img/a%20b.png", "img/c#1?.png"];
  for (const file of files) writeFileSync(join(root, file), PNG);
  const sources = [
    "그림/가 나.png", "그림/가 나.png".normalize("NFD"), encodeURI("그림/다.png"), "./그림/다.png", "../docs/그림/다.png",
    "/docs/그림/다.png", "/img/50% off.png", "/img/50%25%20off.png", "../img/a%20b.png", "../img/c#1?.png", "../img/c%231%3F.png",
    "../logo.png?raw=true#gh-dark-mode-only", join(root, "logo.png"), encodeURI(join(root, "docs/그림/다.png")),
    `file://${join(root, "logo.png")}`, `file://${encodeURI(join(root, "docs/한글 이름.png"))}`,
  ];
  for (const source of sources) assert.equal((await readImage(root, { document, source, isAllowed: false })).type, "image/png", source);
});

test("images that are written again are announced", async () => {
  const seen: string[] = [];
  const stop = await watchImages(root, { document, sources: ["../logo.png", "later.png", "../../secret.png", "other.png"] }, (source) => seen.push(source));
  // Only its listeners are stopped, so the test has to keep the process going.
  const wait = async (count: number) => {
    for (let round = 0; seen.length < count && round < 100; round += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  };
  await new Promise((resolve) => setTimeout(resolve, 100));
  writeFileSync(join(root, "logo.png"), Buffer.concat([PNG, PNG]));
  writeFileSync(join(root, "docs/later.png"), PNG);
  await wait(2);
  assert.deepEqual(seen.sort(), ["../logo.png", "later.png"]);
  stop();
  writeFileSync(join(root, "logo.png"), PNG);
  await new Promise((resolve) => setTimeout(resolve, 1700));
  assert.equal(seen.length, 2);
});

test("addresses of the own network are told from public ones", () => {
  for (const address of ["8.8.8.8", "2606:4700::1111"]) assert.ok(isPublic(address), address);
  for (const address of ["10.1.2.3", "100.64.1.1", "172.31.0.1", "0.0.0.0", "255.255.255.255", "::", "::1", "fd00::1", "fe80::1", "::ffff:8.8.8.8", "name"]) {
    assert.ok(!isPublic(address), address);
  }
});

test("types come from the content", () => {
  assert.equal(imageType(Buffer.from('<?xml version="1.0"?>\n<!-- x -->\n<svg xmlns="a"/>')), "image/svg+xml");
  assert.equal(imageType(Buffer.from("<html><svg>")), null);
  assert.equal(imageType(new Uint8Array()), null);
});

test("new images never replace a file", async () => {
  const add = (name: string, data = PNG) => addImage({ document, name, data: data.toString("base64") });
  assert.deepEqual(await add("사진 1.jpeg"), { source: encodeURI("assets/사진-1.png") });
  assert.deepEqual(await add("사진 1.png"), { source: encodeURI("assets/사진-1-2.png") });
  assert.deepEqual(await add("../../../up.png"), { source: "assets/up.png" });
  assert.deepEqual(await add(".."), { source: "assets/image.png" });
  await assert.rejects(add("x.png", Buffer.from("no image")), /not an image/);
  assert.deepEqual(readdirSync(join(root, "docs/assets")).length, 4);
  mkdirSync(join(root, "images"));
  const readme = join(root, "README.md");
  assert.deepEqual(await addImage({ document: readme, name: "a.png", data: PNG.toString("base64") }), { source: "images/a.png" });
  await assert.rejects(addImage({ document: join(root, "logo.png"), name: "a.png", data: "" }), /not a text document/);
  await assert.rejects(addImage({ document: join(root, "missing.md"), name: "a.png", data: "" }));
});

test("a document is created again, but not over a new one", async () => {
  const data = Buffer.from("text").toString("base64");
  await assert.rejects(restoreDocument({ document, data }), /EEXIST/);
  assert.equal(readFileSync(document, "utf8"), "# a\n");
  await restoreDocument({ document: join(root, "docs/new.txt"), data });
  assert.equal(readFileSync(join(root, "docs/new.txt"), "utf8"), "text");
  await assert.rejects(restoreDocument({ document: join(root, "docs/run.sh"), data }), /not a text document/);
});

test("links lead to files", async () => {
  const find = async (address: string) => (await findFile(root, { document, address })).path;
  assert.equal(await find("other.md#part"), "docs/other.md");
  assert.equal(await find("other"), "docs/other.md");
  assert.equal(await find(".."), "README.md");
  assert.equal(await find("nothing.md"), null);
});
