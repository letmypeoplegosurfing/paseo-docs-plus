import assert from "node:assert/strict";
import { test } from "node:test";
import { openDrafts, withDraft } from "../client/drafts";

const draft = (mine: string) => ({ base: "", mine });

test("a tab that shows another file keeps the draft of the one before, and only for it", () => {
  openDrafts("tab", {});
  const first = withDraft("tab", "/a.md", draft("a"));
  assert.deepEqual(first, { "/a.md": draft("a") });
  // The tab now shows another file, and the first one still writes its draft while it closes.
  openDrafts("tab", first);
  assert.deepEqual(withDraft("tab", "/b.md", draft("b")), { "/a.md": draft("a"), "/b.md": draft("b") });
  assert.deepEqual(withDraft("tab", "/a.md", draft("a2")), { "/b.md": draft("b"), "/a.md": draft("a2") });
  assert.deepEqual(withDraft("tab", "/b.md", null), { "/a.md": draft("a2") });
});

test("a tab keeps the last drafts only", () => {
  openDrafts("tab", {});
  for (const name of ["a", "b", "c"]) withDraft("tab", name, draft(name));
  assert.deepEqual(Object.keys(withDraft("tab", "d", draft("d"))), ["b", "c", "d"]);
  assert.deepEqual(withDraft("other", "a", null), {});
});
