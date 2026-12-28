// Builds all packs and their list of sources. Files with the same content after unpacking stay
// as they are, because other versions of Node.js can compress the same bytes differently.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { manifest } from "./manifest.mjs";
import { buildPacks, differences, encode, MANIFEST, stored } from "./packs.mjs";
import { root } from "./sources.mjs";

const packs = await buildPacks();
let count = 0;
function write(file, bytes) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), bytes);
  console.log(`${file} ${(bytes.length / 1e6).toFixed(2)} MB`);
  count += 1;
}
for (const pack of packs) if (differences(pack).length) write(pack.file, encode(pack));
const text = Buffer.from(manifest(packs));
if (!stored(MANIFEST)?.equals(text)) write(MANIFEST, text);
console.log(`${count} files written, ${packs.length + 1 - count} already up to date`);
