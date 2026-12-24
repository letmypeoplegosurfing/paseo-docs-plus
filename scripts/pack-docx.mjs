// The frame that shows a document has no network access, so its libraries travel as text.
// Run `npm run vendor` after updating docx-preview or jszip.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const jszip = path.dirname(require.resolve("jszip/package.json"));
const docx = path.resolve(path.dirname(require.resolve("docx-preview")), "..");
const vendor = new URL("../client/vendor/", import.meta.url);
mkdirSync(vendor, { recursive: true });

const script = [path.join(jszip, "dist/jszip.min.js"), path.join(docx, "dist/docx-preview.min.js")]
  .map((file) => readFileSync(file, "utf8").replace(/\/\/# sourceMappingURL=.*/g, ""))
  .join("\n;\n")
  // This text would end the script element it is put into.
  .replace(/<\/script/gi, "<\\/script")
  .replace(/<!--/g, "<\\!--");
writeFileSync(new URL("libraries.json", vendor), JSON.stringify({ script }));
writeFileSync(new URL("LICENSE-jszip", vendor), readFileSync(path.join(jszip, "LICENSE.markdown")));
writeFileSync(new URL("LICENSE-docx-preview", vendor), readFileSync(path.join(docx, "LICENSE")));
