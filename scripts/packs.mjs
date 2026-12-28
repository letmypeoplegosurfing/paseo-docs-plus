// All packed files of the plugin: how they are built, stored and described. `npm run vendor`
// writes them and `npm run verify` compares them.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { brotliCompressSync, brotliDecompressSync, constants, gunzipSync, gzipSync } from "node:zlib";
import { docxPacks } from "./pack-docx.mjs";
import { editorPacks } from "./pack-editor.mjs";
import { enginePacks } from "./pack-engines.mjs";
import { hwpPacks } from "./pack-hwp.mjs";
import { viewerPacks } from "./pack-viewer.mjs";
import { root } from "./sources.mjs";

export const MANIFEST = "server/vendor/SOURCES.md";
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const stored = (file) => {
  const place = path.join(root, file);
  return existsSync(place) ? readFileSync(place) : null;
};

/** Builds everything in memory. Each pack has a `file`, a `format` and `entries` by name. */
export async function buildPacks() {
  const packs = [];
  for (const build of [viewerPacks, docxPacks, hwpPacks, enginePacks, editorPacks]) packs.push(...(await build()));
  return packs;
}

/** How the entries of a file are stored. Brotli is smaller, but only the host can unpack it. */
const FORMATS = {
  text: { pack: (bytes) => bytes.toString(), unpack: (text) => Buffer.from(text) },
  gzip: {
    pack: (bytes) => gzipSync(bytes, { level: 9 }).toString("base64"),
    unpack: (text) => decompress(gunzipSync, text),
  },
  brotli: {
    pack: (bytes) =>
      brotliCompressSync(bytes, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24 },
      }).toString("base64"),
    unpack: (text) => decompress(brotliDecompressSync, text),
  },
};

function decompress(unpack, text) {
  const packed = Buffer.from(text, "base64");
  if (packed.toString("base64") !== text) throw new Error("This is not plain base64");
  const { buffer, engine } = unpack(packed, { info: true });
  if (engine.bytesWritten !== packed.length) throw new Error("There is more data after the packed bytes");
  return buffer;
}

export function encode({ format, entries }) {
  if (format === "file") return entries[""].bytes;
  const texts = Object.entries(entries).map(([name, { bytes }]) => [name, FORMATS[format].pack(bytes)]);
  return Buffer.from(JSON.stringify(Object.fromEntries(texts)));
}

const describe = (bytes) => `${bytes.length} bytes, SHA-256 ${sha256(bytes)}`;

/** What differs between a stored file and a new build, after unpacking. Nothing if they are the same. */
export function differences({ file, format, entries }) {
  const found = stored(file);
  if (!found) return ["The file is missing"];
  if (format === "file") return compare("", found, entries[""].bytes);
  let texts;
  try {
    texts = JSON.parse(found.toString());
  } catch (error) {
    return [`The file is not JSON: ${error.message}`];
  }
  const problems = [];
  if (JSON.stringify(texts) !== found.toString()) problems.push("The JSON text is not written the way that JSON.stringify does");
  if (Object.keys(texts).join("\n") !== Object.keys(entries).join("\n")) {
    const extra = Object.keys(texts).filter((name) => !(name in entries));
    const missing = Object.keys(entries).filter((name) => !(name in texts));
    problems.push(`The entries differ. Not expected: ${extra.join(", ") || "none"}. Missing: ${missing.join(", ") || "none"}`);
  }
  for (const [name, { bytes }] of Object.entries(entries)) {
    if (!(name in texts)) continue;
    try {
      problems.push(...compare(`${name}: `, FORMATS[format].unpack(texts[name]), bytes));
    } catch (error) {
      problems.push(`${name}: The stored data cannot be unpacked. ${error.message}`);
    }
  }
  return problems;
}

function compare(name, found, built) {
  if (found.equals(built)) return [];
  let place = 0;
  while (place < found.length && found[place] === built[place]) place += 1;
  return [`${name}The bytes differ from byte ${place} on\n    stored: ${describe(found)}\n    built:  ${describe(built)}`];
}

/** Files beside the packs that no script makes. */
export function unknownFiles(packs) {
  const known = new Set([MANIFEST, ...packs.map(({ file }) => file)]);
  return ["client/vendor", "server/vendor"]
    .flatMap((folder) =>
      readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => !entry.isDirectory())
        .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/")),
    )
    .filter((file) => !known.has(file))
    .sort();
}
