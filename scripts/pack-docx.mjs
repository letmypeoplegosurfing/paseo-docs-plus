// The frame that shows a document has no network access, so its libraries travel as text.
// Run `npm run vendor` after updating docx-preview or jszip.
import { change, copy, forScriptElement, replaceCounted } from "./sources.mjs";

const SOURCE_MAP = change(
  "`dist/jszip.min.js` and `dist/docx-preview.min.js`",
  "The comment `//# sourceMappingURL=` is removed",
  "It names a file that is not in the plugin.",
);

export function docxPacks() {
  const libraries = [copy("jszip", "dist/jszip.min.js"), copy("docx-preview", "dist/docx-preview.min.js")];
  const texts = libraries.map(({ bytes }) => replaceCounted(bytes.toString(), /\/\/# sourceMappingURL=.*/g, ""));
  const { code, changes } = forScriptElement(texts.map(({ result }) => result).join("\n;\n"));
  const comments = texts.reduce((sum, { count }) => sum + count, 0);
  const script = {
    bytes: Buffer.from(code),
    origin: {
      kind: "copy",
      files: libraries.flatMap(({ origin }) => origin.files),
      changes: [...(comments ? [[SOURCE_MAP, comments]] : []), ...changes],
    },
  };
  return [
    { file: "client/vendor/libraries.json", format: "text", entries: { script } },
    { file: "client/vendor/LICENSE-jszip", format: "file", entries: { "": copy("jszip", "LICENSE.markdown") } },
    { file: "client/vendor/LICENSE-docx-preview", format: "file", entries: { "": copy("docx-preview", "LICENSE") } },
  ];
}
