// Writes server/vendor/SOURCES.md, which tells people where each packed byte comes from.
import { encode, sha256, stored } from "./packs.mjs";
import { folder, OPTIONS, packageIn } from "./sources.mjs";

const count = (number, one, many = `${one}s`) => `${number.toLocaleString("en")} ${number === 1 ? one : many}`;
const size = (bytes) => bytes.length.toLocaleString("en");
const label = ({ name, version }) => `${name} ${version}`;
const row = (...cells) => `| ${cells.map((cell) => String(cell).replaceAll("|", "\\|")).join(" | ")} |`;
const table = (head, rows) => [row(...head), row(...head.map(() => "---")), ...rows.map((cells) => row(...cells))].join("\n");
const isWasm = (bytes) => bytes.subarray(0, 4).toString("latin1") === "\0asm";
/** Character maps of PDF.js. There are too many of them for a line each. */
const isMap = (name) => name.endsWith(".bcmap");

const STORED = {
  text: "A JSON object with the text of the entry.",
  gzip: "A JSON object. Its values are the entries, packed with gzip and written as base64.",
  brotli: "A JSON object. Its values are the entries, packed with Brotli and written as base64.",
};

export function manifest(packs) {
  const changes = [];
  /** The numbers of changes, in the order in which the document names them. */
  const numbered = (list) =>
    list.map(([change, places]) => {
      if (!changes.includes(change)) changes.push(change);
      return `change ${changes.indexOf(change) + 1} (${count(places, "place")})`;
    });
  const originOf = ({ kind, files, isUnpacked, changes: made }) => {
    if (kind === "bundle") return "Bundle, see below";
    const names = files.map((file) => `\`${file.file}\` of ${label(file)}`).join(", then ");
    if (made.length) return `${names}, with ${numbered(made).join(", ")}`;
    return `${isUnpacked ? "Unpacked content" : "Unchanged copy"} of ${names}`;
  };

  const plain = packs.filter(({ format }) => format === "file");
  const plainRows = plain.map(({ file, entries: { "": { bytes, origin } } }) => [
    `\`${file}\``,
    size(bytes),
    `\`${sha256(bytes)}\``,
    origin.kind === "assembled"
      ? `The license files of ${origin.packages.map(label).join(", ")}. ${origin.note}`.trim()
      : originOf(origin),
  ]);

  const sections = packs.filter((pack) => !plain.includes(pack)).map((pack) => {
    // What the repository has counts here, because Node.js versions can compress differently.
    const file = stored(pack.file) ?? encode(pack);
    const entries = Object.entries(pack.entries);
    const maps = entries.filter(([name]) => isMap(name));
    const rows = entries
      .filter(([name]) => !isMap(name))
      .map(([name, { bytes, origin }]) => [`\`${name}\``, size(bytes), `\`${sha256(bytes)}\``, originOf(origin)]);
    if (maps.length) {
      const list = maps.map(([name, { bytes }]) => `${sha256(bytes)}  ${name}\n`).join("");
      const total = maps.reduce((sum, [, { bytes }]) => sum + bytes.length, 0);
      const { files } = maps[0][1].origin;
      rows.push([
        `${maps.length} files \`*.bcmap\``,
        total.toLocaleString("en"),
        `\`${sha256(Buffer.from(list))}\` (of the list, see below)`,
        `Unchanged copies of all \`cmaps/*.bcmap\` of ${label(files[0])}`,
      ]);
    }
    const bundles = entries
      .filter(([, { origin }]) => origin.kind === "bundle")
      .map(([name, { origin }]) =>
        [
          `**\`${name}\`** is bundled from ${origin.entry}.\n`,
          ...(origin.options.length ? [`- Other options: ${origin.options.join(", ")}`] : []),
          `- Our files: ${origin.own.map((file) => `\`${file}\``).join(", ") || "none"}`,
          `- Packages: ${origin.packages.map(label).join(", ") || "none"}`,
          `- Changes to the code: ${numbered(origin.changes).join(", ") || "none"}`,
          ...(origin.around ? [`- ${origin.around}`] : []),
        ].join("\n"),
      );
    const parts = [
      `### \`${pack.file}\``,
      `${STORED[pack.format]} ${size(file)} bytes, SHA-256 of the file \`${sha256(file)}\`.`,
      table(["Entry", "Bytes", "SHA-256 of the unpacked bytes", "Origin"], rows),
      ...bundles,
    ];
    if (maps.length) {
      parts.push(
        "The checksum of the character maps is the one of the list that this command prints in `node_modules/pdfjs-dist/cmaps`: `LC_ALL=C sh -c 'shasum -a 256 *.bcmap' | shasum -a 256`.",
      );
    }
    return parts.join("\n\n");
  });

  const all = packs.flatMap((pack) =>
    Object.entries(pack.entries).map(([name, entry]) => ({ ...entry, place: `\`${pack.file}\`${name && `, \`${name}\``}` })),
  );
  const packages = new Map(
    all
      .flatMap(({ origin }) => origin.files ?? origin.packages)
      .concat(all.flatMap(({ origin }) => origin.packages ?? []))
      .map((used) => [label(used), used]),
  );
  const esbuild = packageIn(folder("esbuild"));

  return `# Where the packed files come from

\`npm run vendor\` writes this list, and \`npm run verify\` checks it. The files in \`server/vendor\` and \`client/vendor\` are made by the scripts \`scripts/pack-*.mjs\` from npm packages and from our code in \`engines/\`, \`frame/\` and \`viewer/\`. All of that is in the [repository](https://github.com/letmypeoplegosurfing/paseo-docs-plus). Nothing is downloaded from elsewhere.

To check it, get the repository and run \`npm ci --ignore-scripts\` and \`npm run verify\`. npm compares each package with its checksum in \`package-lock.json\`, and the script builds all packs again and compares the unpacked bytes.

What this does not show: that the packages do what their authors say, and that their compiled files, such as the WebAssembly below, were made from the source code that the authors publish.

Code is bundled with esbuild ${esbuild.version}. All bundles have these options: ${Object.entries(OPTIONS).map(([name, value]) => `${name} ${value}`).join(", ")}. Other values are named with the bundle.

## WebAssembly

${wasmSection(all)}

## Files stored as they are

${table(["File", "Bytes", "SHA-256", "Origin"], plainRows)}

## Packed files

${sections.join("\n\n")}

## Changes to the code of libraries

The numbers are those from above. Places in files of which no code is in the bundle are not counted.

${table(["Number", "Where", "Change", "Reason"], changes.map(({ target, what, reason }, index) => [index + 1, target, what, reason]))}

## Packages

${count(packages.size, "package")} have code, data or license texts in the packs. Some of them already contain code of other projects, which their license files name. The integrity is the checksum of the package file in the npm registry, as in \`package-lock.json\`.

${table(
  ["Package", "Version", "Integrity"],
  [...packages.keys()].sort().map((key) => [packages.get(key).name, packages.get(key).version, `\`${packages.get(key).integrity}\``]),
)}
`;
}

function wasmSection(all) {
  const modules = all.filter(({ bytes }) => isWasm(bytes));
  const changed = modules.filter(({ origin }) => origin.kind !== "copy" || origin.changes.length || origin.isUnpacked);
  const others = all.filter(({ bytes }) => !isWasm(bytes));
  const hidden = others.filter(({ bytes }) => bytes.includes("\0asm\x01\0\0\0", 0, "latin1") || bytes.includes("AGFzbQ"));
  if (hidden.length) throw new Error(`There is WebAssembly inside of ${hidden.map(({ place }) => place).join(", ")}`);
  const builders = others.filter(({ bytes }) => bytes.includes("0,97,115,109"));
  return `${count(modules.length, "module")}. ${
    changed.length
      ? `These are not the same as the file in the package: ${changed.map(({ place }) => place).join("; ")}.`
      : "Each one has the same bytes as the file in the package."
  }

${table(
  ["Where", "Bytes", "SHA-256", "File in the package"],
  modules.map(({ place, bytes, origin }) => [place, size(bytes), `\`${sha256(bytes)}\``, `\`${origin.files[0].file}\` of ${label(origin.files[0])}`]),
)}

No other entry contains a WebAssembly file, neither as bytes nor as base64. Library code in ${builders.map(({ place }) => place).join(" and ")} puts together small modules while it runs: PDF.js for functions in PDF files, and the Emscripten code of PDFium and Tesseract for callbacks.`;
}
