import assert from "node:assert/strict";
import { test } from "node:test";
import { editorMessages } from "../client/editor-messages";
import { messages } from "../client/messages";
import { FRAME_LABELS } from "../client/viewer-frame";
import { actionOf, BAR_LABELS } from "../viewer/bar";
import { isForApp, isShortcutInSyllable } from "../viewer/keys";

/** Turns "Cmd+Shift+W" into the key that a browser reports. `key` is for other keyboards. */
function press(combo: string, key?: string) {
  const parts = combo.split("+");
  const name = parts.pop()!;
  const code = /^[A-Z]$/.test(name) ? `Key${name}` : /^\d$/.test(name) ? `Digit${name}` : ({ "`": "Backquote", "[": "BracketLeft", ",": "Comma" }[name] ?? name);
  const has = (modifier: string) => parts.includes(modifier);
  return {
    key: key ?? (name.length === 1 && !has("Shift") ? name.toLowerCase() : name),
    code,
    metaKey: has("Cmd"),
    ctrlKey: has("Ctrl"),
    altKey: has("Alt"),
    shiftKey: has("Shift"),
    isComposing: false,
    keyCode: 0,
  };
}
const goes = (combo: string, options: { mac?: boolean; inText?: boolean; isAltGr?: boolean; key?: string } = {}) =>
  isForApp(press(combo, options.key), { mac: options.mac ?? true, inText: options.inText ?? true, isAltGr: options.isAltGr ?? false });

test("keys of the app leave a text", () => {
  for (const combo of ["Cmd+W", "Cmd+K", "Cmd+Shift+W", "Cmd+T", "Cmd+Shift+[", "Cmd+1", "Cmd+Alt+1", "Cmd+P", "Cmd+,", "Ctrl+Tab", "Ctrl+Shift+Tab", "Ctrl+`", "Ctrl+Shift+`", "Cmd+Shift+A", "Cmd+Shift+C", "Cmd+Alt+Shift+ArrowLeft"])
    assert.ok(goes(combo), combo);
  for (const combo of ["Ctrl+W", "Ctrl+Shift+T", "Ctrl+B", "Ctrl+K", "Alt+1", "Alt+Shift+W", "Ctrl+Shift+E"])
    assert.ok(goes(combo, { mac: false }), combo);
  // A Korean keyboard.
  assert.ok(goes("Cmd+W", { key: "ㅈ" }));
});

test("typing and editing stay in the document", () => {
  for (const combo of ["A", "Shift+A", "Enter", "Escape", "Tab", "F7", "ArrowUp"]) assert.ok(!goes(combo) && !goes(combo, { inText: false }), combo);
  for (const [mod, mac] of [["Cmd", true], ["Ctrl", false]] as const) {
    for (const key of ["A", "C", "X", "V", "Shift+V", "Z", "Shift+Z"]) {
      assert.ok(!goes(`${mod}+${key}`, { mac }), key);
      assert.ok(!goes(`${mod}+${key}`, { mac, inText: false }), key);
    }
  }
  assert.ok(!goes("Ctrl+Y", { mac: false }));
  assert.ok(goes("Cmd+Y"));
  assert.ok(!goes("Cmd+V", { key: "ㅍ" }));
  assert.ok(!goes("Cmd+Z", { key: "ㅋ" }));
});

test("keys that move the cursor or delete stay in a text only", () => {
  for (const combo of ["Cmd+ArrowLeft", "Cmd+Shift+ArrowLeft", "Alt+ArrowRight", "Cmd+Shift+Backspace", "Alt+Backspace", "Cmd+Enter", "Ctrl+A", "Ctrl+K"]) {
    assert.ok(!goes(combo), combo);
    assert.ok(goes(combo, { inText: false }), combo);
  }
  assert.ok(!goes("Ctrl+Shift+ArrowLeft", { mac: false }));
});

test("symbols are not shortcuts", () => {
  assert.ok(!goes("Alt+W", { key: "∑" }));
  assert.ok(!goes("Alt+Shift+W", { key: "„" }));
  assert.ok(!goes("Alt+E", { key: "Dead" }));
  assert.ok(!goes("Ctrl+Alt+Q", { mac: false, key: "@", isAltGr: true }));
});

const inSyllable = (combo: string, options: { mac?: boolean; isEditor?: boolean; isAltGr?: boolean; key?: string; code?: string } = {}) => {
  const { mac = true, isEditor = true, isAltGr = false, key, code } = options;
  const event = { ...press(combo, key), ...(code !== undefined && { code }) };
  assert.ok(!isShortcutInSyllable(event, { mac, isEditor, isAltGr }), `${combo} outside of a syllable`);
  const results = [{ isComposing: true }, { keyCode: 229 }].map((more) => isShortcutInSyllable({ ...event, ...more }, { mac, isEditor, isAltGr }));
  assert.equal(results[0], results[1]);
  return results[0];
};

test("shortcuts work before the last syllable is finished", () => {
  for (const combo of ["Cmd+W", "Cmd+K", "Cmd+Shift+W", "Cmd+Shift+[", "Cmd+K", "Cmd+B", "Cmd+S", "Cmd+F", "Cmd+0", "Cmd+Alt+Shift+ArrowLeft", "Cmd+Enter", "Cmd+Z", "Ctrl+Tab", "Ctrl+Shift+Tab", "Ctrl+`"])
    assert.ok(inSyllable(combo), combo);
  assert.ok(inSyllable("Cmd+W", { key: "ㅈ" }));
  for (const combo of ["Ctrl+W", "Ctrl+Shift+T", "Ctrl+Tab", "Ctrl+S", "Ctrl+Y"]) assert.ok(inSyllable(combo, { mac: false }), combo);
  assert.ok(inSyllable("Ctrl+W", { mac: false, key: "ㅈ" }));
});

test("the input method keeps its own keys", () => {
  for (const mac of [true, false]) {
    // The last one is how Korean words become Hanja.
    for (const combo of ["A", "Shift+A", "Enter", "Escape", "Tab", "ArrowLeft", "Backspace", "Alt+W", "Alt+Enter"]) assert.ok(!inSyllable(combo, { mac }), combo);
  }
  for (const combo of ["Ctrl+K", "Ctrl+J", "Ctrl+Shift+J", "Ctrl+Enter"]) assert.ok(!inSyllable(combo), combo);
  assert.ok(!inSyllable("Ctrl+W", { mac: false, key: "Process" }));
  assert.ok(!inSyllable("Cmd+W", { code: "" }));
  assert.ok(!inSyllable("Ctrl+Alt+Q", { mac: false, key: "@", isAltGr: true }));
});

test("copying, deleting and the cursor are left to the browser within a syllable", () => {
  for (const combo of ["Cmd+C", "Cmd+V", "Cmd+A", "Cmd+ArrowLeft", "Cmd+Backspace", "Cmd+Q", "Cmd+R"]) assert.ok(!inSyllable(combo), combo);
  assert.ok(!inSyllable("Cmd+Z", { isEditor: false }));
});

test("a key within a syllable never reaches Paseo by itself, but its modifiers do", () => {
  const options = { mac: true, inText: true, isAltGr: false };
  assert.ok(!isForApp({ ...press("Cmd+W"), isComposing: true }, options));
  assert.ok(!isForApp({ ...press("Cmd+W"), keyCode: 229 }, options));
  assert.ok(isForApp({ ...press("Cmd+Meta"), isComposing: true }, options));
  assert.ok(!isForApp({ ...press("Alt+Alt"), isComposing: true }, options));
});

test("the menu of the app keeps its keys", () => {
  for (const combo of ["Cmd+Q", "Cmd+H", "Cmd+Alt+H", "Cmd+M", "Cmd+R", "Cmd+Shift+R", "Cmd+Shift+N", "Cmd+Alt+I", "Ctrl+Cmd+F", "Cmd+`"]) assert.ok(!goes(combo), combo);
  for (const combo of ["Ctrl+R", "Ctrl+Shift+R", "Ctrl+Shift+N", "Ctrl+Shift+I", "Ctrl+M"]) assert.ok(!goes(combo, { mac: false }), combo);
  assert.ok(goes("Cmd+N"));
  assert.ok(goes("Cmd+Shift+M"));
});

test("modifiers are reported with their own keys", () => {
  assert.ok(isForApp({ ...press("Cmd+Meta"), code: "MetaLeft" }, { mac: true, inText: true, isAltGr: false }));
  assert.ok(!goes("Shift+Shift"));
});

test("the bar knows its keys on every keyboard", () => {
  const action = (combo: string, key?: string) => actionOf(press(combo, key));
  assert.equal(action("Cmd+F"), "find");
  assert.equal(action("Cmd+F", "ㄹ"), "find");
  assert.equal(action("Cmd+Shift+F"), undefined);
  assert.equal(action("Cmd+Alt+F"), undefined);
  assert.equal(action("Cmd+G", "ㅎ"), "next");
  assert.equal(action("Cmd+Shift+G"), "previous");
  assert.equal(action("Cmd+0"), "resetZoom");
  assert.equal(action("Cmd+Equal", "="), "zoomIn");
  assert.equal(action("Cmd+Minus", "-"), "zoomOut");
  // On a French keyboard, this letter is where others have a Q.
  assert.equal(actionOf({ ...press("Cmd+Q"), key: "f" }), "find");
});

test("the bar has its texts in all languages", () => {
  for (const name of BAR_LABELS) assert.ok((FRAME_LABELS as readonly string[]).includes(name), name);
  for (const [locale, texts] of Object.entries(messages.resources)) {
    for (const name of [...BAR_LABELS, "highlightChanges", "follow", "addNote"]) assert.ok((texts as Record<string, string>)[name], `${locale} ${name}`);
    assert.ok(locale in editorMessages.resources);
  }
});
