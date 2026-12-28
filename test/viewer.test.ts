import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { DRAWINGS_SCRIPT, PAGE_SCRIPT, PDF_SCRIPT, SLIDES_SCRIPT, WORD_SCRIPT } from "../client/page-frame";
import { SHEET_SCRIPT } from "../client/sheet-frame";
import { FRAME_LABELS, type FrameLabels, viewerHtml } from "../client/viewer-frame";
import { createHistory, PAUSE } from "../viewer/comparer";

const root = process.env.DOCS_PLUS_ROOT!;

test("the packed script is up to date", async () => {
  const { packViewer } = await import(pathToFileURL(join(root, "scripts/pack-viewer.mjs")).href);
  assert.equal(readFileSync(join(root, "client/vendor/viewer.json"), "utf8"), await packViewer());
});

test("the scripts of all frames can be parsed", () => {
  const labels = Object.fromEntries(FRAME_LABELS.map((name) => [name, `</script>"${name}`])) as FrameLabels;
  for (const script of [WORD_SCRIPT, SLIDES_SCRIPT, PDF_SCRIPT, DRAWINGS_SCRIPT].map((own) => PAGE_SCRIPT + own).concat(SHEET_SCRIPT)) {
    const html = viewerHtml({ theme: { colors: { surface0: "#ffffff" } } as never, labels, script });
    const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(([, code]) => code);
    assert.equal(scripts.length, 2);
    for (const code of scripts) new Function(code);
  }
});

const history = () =>
  createHistory<string[], string>({
    sizeOf: (words) => words.length,
    limit: 10,
    compare: (before, after) => [
      ...after.filter((word) => !before.includes(word)),
      ...before.filter((word) => !after.includes(word)).map((word) => `-${word}`),
    ],
    spanOf: (word, version) => [version.indexOf(word), version.indexOf(word) + 1],
  });

test("several saves in a row add up", () => {
  const add = history();
  assert.deepEqual(add(["a"], 0).changes, []);
  assert.deepEqual(add(["a", "b"], 1000), { changes: ["b"], newest: 0 });
  assert.deepEqual(add(["a", "b", "c"], 2000), { changes: ["b", "c"], newest: 1 });
  // Programs often write a file twice.
  assert.deepEqual(add(["a", "b", "c"], 3000).changes, ["b", "c"]);
  assert.deepEqual(add(["a", "b", "c"], 3000 + 10 * PAUSE).changes, ["b", "c"]);
});

test("after a pause, only the new changes count", () => {
  const add = history();
  add(["a"], 0);
  add(["a", "b"], 1000);
  assert.deepEqual(add(["a", "b", "c"], 1001 + PAUSE).changes, ["c"]);
  assert.deepEqual(add(["a", "b", "c", "d"], 2000 + PAUSE).changes, ["c", "d"]);
});

test("an undone change leaves no marks", () => {
  const add = history();
  add(["a"], 0);
  add(["a", "b"], 1000);
  assert.deepEqual(add(["a"], 2000), { changes: [], newest: -1 });
});

test("a document that is too large is not compared", () => {
  const add = history();
  add(["a"], 0);
  const large = Array.from({ length: 11 }, (_, index) => String(index));
  assert.equal(add(large, 1).isTooLarge, true);
  assert.deepEqual(add(["a", "b"], 2), { changes: [], newest: -1 });
});
