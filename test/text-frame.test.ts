import assert from "node:assert/strict";
import { test } from "node:test";
import { themeMessage } from "../client/text-frame";

const theme = (surface0: string) => ({ colors: { surface0, foreground: "#777777", accent: "#e0a15a" } }) as never;
const DARK = "#1c1b1a";
const LIGHT = "#fbf1c7";

test("the editor follows the theme of Paseo", () => {
  for (const [surface0, isDark] of [[DARK, true], [LIGHT, false]] as const) {
    const message = themeMessage(theme(surface0), "paseo");
    assert.equal(message.colors.surface0, surface0);
    assert.equal(message.colors.foreground, "#777777");
    assert.equal(message.isDark, isDark);
  }
});

test("light and dark do not depend on the theme of Paseo", () => {
  for (const surface0 of [DARK, LIGHT]) {
    const light = themeMessage(theme(surface0), "light");
    assert.equal(light.colors.surface0, "#ffffff");
    assert.equal(light.isDark, false);
    const dark = themeMessage(theme(surface0), "dark");
    assert.equal(dark.colors.surface0, "#191919");
    assert.equal(dark.isDark, true);
  }
});

test("the accent stays unless the theme is of the other kind", () => {
  assert.equal(themeMessage(theme(LIGHT), "light").colors.accent, "#e0a15a");
  assert.equal(themeMessage(theme(DARK), "dark").colors.accent, "#e0a15a");
  assert.notEqual(themeMessage(theme(DARK), "light").colors.accent, "#e0a15a");
  assert.notEqual(themeMessage(theme(LIGHT), "dark").colors.accent, "#e0a15a");
});
