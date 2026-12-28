// The frames that show documents get this script as text. Run `npm run vendor` after changing a
// file in viewer/. test/viewer.test.ts tells if it was forgotten.
import { bundle, forScriptElement } from "./sources.mjs";

export async function viewerPacks() {
  const { code: bundled, origin } = await bundle({ file: "viewer/index.ts", globalName: "viewer", charset: "utf8" });
  const { code, changes } = forScriptElement(bundled);
  const script = { bytes: Buffer.from(code), origin: { ...origin, changes: [...origin.changes, ...changes] } };
  return [{ file: "client/vendor/viewer.json", format: "text", entries: { script } }];
}

export async function packViewer() {
  const [{ entries }] = await viewerPacks();
  return JSON.stringify({ script: entries.script.bytes.toString() });
}
