// The frames that show documents get this script as text. Run `npm run vendor:viewer` after
// changing a file in viewer/. test/viewer.test.ts tells if it was forgotten.
import { writeFileSync } from "node:fs";
import { build } from "esbuild";

export async function packViewer() {
  const { outputFiles } = await build({
    entryPoints: [new URL("../viewer/index.ts", import.meta.url).pathname],
    bundle: true,
    format: "iife",
    globalName: "viewer",
    target: "es2022",
    minify: true,
    charset: "utf8",
    write: false,
  });
  // These texts would end the script element it is put into.
  const script = outputFiles[0].text.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
  return JSON.stringify({ script });
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  writeFileSync(new URL("../client/vendor/viewer.json", import.meta.url), await packViewer());
}
