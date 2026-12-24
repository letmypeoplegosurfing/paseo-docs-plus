// Server code cannot tell where its plugin is installed, so the renderer has to be part of the
// bundle. Run `npm run vendor` after updating @rhwp/core.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { brotliCompressSync, constants } from "node:zlib";

const require = createRequire(import.meta.url);
const read = (file) => readFileSync(require.resolve(`@rhwp/core/${file}`));
const target = (file) => new URL(`../server/vendor/${file}`, import.meta.url);

const wasm = brotliCompressSync(read("rhwp_bg.wasm"), {
  params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24 },
});
writeFileSync(target("rhwp-wasm.json"), JSON.stringify({ brotli: wasm.toString("base64") }));
// `import.meta` is empty in the CommonJS bundle. It is only used to download the WASM file.
const code = read("rhwp.js").toString();
const url = "new URL('rhwp_bg.wasm', import.meta.url)";
if (!code.includes(url)) throw new Error("rhwp.js changed; check how it loads its WASM file");
writeFileSync(target("rhwp.js"), code.replace(url, "undefined"));
writeFileSync(target("rhwp.d.ts"), read("rhwp.d.ts"));
writeFileSync(target("LICENSE-rhwp"), read("LICENSE"));
writeFileSync(target("THIRD_PARTY_LICENSES-rhwp.md"), read("notices/THIRD_PARTY_LICENSES.md"));
