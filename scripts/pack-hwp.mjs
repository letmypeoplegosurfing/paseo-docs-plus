// Server code cannot tell where its plugin is installed, so the renderer has to be part of the
// bundle. Run `npm run vendor` after updating @rhwp/core.
import { change, copy } from "./sources.mjs";

const URL_OF_WASM = "new URL('rhwp_bg.wasm', import.meta.url)";
const NO_URL = change(
  "`rhwp.js`",
  `\`${URL_OF_WASM}\` becomes \`undefined\``,
  "`import.meta` is empty in the CommonJS bundle that Paseo makes. The address is only used to download the WASM file, and the plugin passes its bytes instead.",
);

export function hwpPacks() {
  const script = copy("@rhwp/core", "rhwp.js");
  const code = script.bytes.toString();
  if (!code.includes(URL_OF_WASM)) throw new Error("rhwp.js changed; check how it loads its WASM file");
  script.bytes = Buffer.from(code.replace(URL_OF_WASM, "undefined"));
  script.origin.changes.push([NO_URL, 1]);
  const plain = (name, entry) => ({ file: `server/vendor/${name}`, format: "file", entries: { "": entry } });
  return [
    { file: "server/vendor/rhwp-wasm.json", format: "brotli", entries: { brotli: copy("@rhwp/core", "rhwp_bg.wasm") } },
    plain("rhwp.js", script),
    plain("rhwp.d.ts", copy("@rhwp/core", "rhwp.d.ts")),
    plain("LICENSE-rhwp", copy("@rhwp/core", "LICENSE")),
    plain("THIRD_PARTY_LICENSES-rhwp.md", copy("@rhwp/core", "notices/THIRD_PARTY_LICENSES.md")),
  ];
}
