// Packs the editor for Markdown and plain text, which runs inside a frame without network access,
// and the two libraries that it asks for when a document has formulas or diagrams.
// Run `npm run vendor` after changing `frame/` or updating a library.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const vendor = path.join(root, "server/vendor/engines");
mkdirSync(vendor, { recursive: true });

/** Folders of all packages that end up in a pack. */
const packages = new Set();

async function bundle(input) {
  const { outputFiles, metafile } = await build({
    bundle: true,
    write: false,
    metafile: true,
    minify: true,
    format: "iife",
    globalName: "engine",
    target: "es2022",
    legalComments: "none",
    logLevel: "error",
    absWorkingDir: root,
    ...input,
  });
  for (const file of Object.keys(metafile.inputs)) {
    const [folder] = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(file) ?? [];
    if (folder) packages.add(path.resolve(root, folder));
  }
  return outputFiles[0].text;
}

function pack(name, code) {
  const text = JSON.stringify({ "engine.js": gzipSync(code, { level: 9 }).toString("base64") });
  writeFileSync(path.join(vendor, `${name}.json`), text);
  console.log(name, `${(text.length / 1e6).toFixed(2)} MB`);
}

/** The styles of KaTeX, with the fonts inside. Every browser of the app reads WOFF2. */
function mathStyles() {
  const folder = path.dirname(createRequire(import.meta.url).resolve("katex"));
  return readFileSync(path.join(folder, "katex.min.css"), "utf8").replace(
    /src:url\(([^)]+\.woff2)\) format\("woff2"\)[^;}]*/g,
    (_, file) => {
      const font = readFileSync(path.join(folder, file)).toString("base64");
      return `src:url(data:font/woff2;base64,${font}) format("woff2")`;
    },
  );
}

const library = (contents) => ({ stdin: { contents, resolveDir: root, loader: "js" } });
pack("editor", await bundle({ entryPoints: ["frame/main.ts"] }));
pack(
  "math",
  `${await bundle(library('export { default } from "katex";'))}
const style = document.createElement("style");
style.textContent = ${JSON.stringify(mathStyles())};
document.head.append(style);
return engine.default;`,
);
pack("diagrams", `${await bundle(library('export { default } from "mermaid";'))}\nreturn engine.default;`);

const licenses = [...packages].sort().map((folder) => {
  const { name, version, license } = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8"));
  const texts = readdirSync(folder)
    .filter((file) => /^(licen[cs]e|notice|copying|third_party_notices)/i.test(file))
    .map((file) => path.join(folder, file))
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, "utf8").trim());
  // This one only has a line in its description.
  if (name === "format" && !license) return `# format ${version} (MIT)\n\nCopyright 2010 - 2014 Sami Samhuri`;
  if (typeof license !== "string" || !texts.length) throw new Error(`Check the license of ${name}`);
  return [`# ${name} ${version} (${license})`, ...texts].join("\n\n");
});
writeFileSync(path.join(vendor, "LICENSES-editor.md"), `${[...new Set(licenses)].join("\n\n")}\n`);
console.log(licenses.length, "licenses");
