// Packs the editor for Markdown and plain text, which runs inside a frame without network access,
// and the two libraries that it asks for when a document has formulas or diagrams.
// Run `npm run vendor` after changing `frame/` or updating a library.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { assembled, bundle, change, copy, folder, replaceCounted } from "./sources.mjs";

const FONTS = change(
  "`dist/katex.min.css`",
  "The address of each WOFF2 font becomes the font itself, as base64. The same fonts in other formats are left out",
  "The frame has no network access, and every browser of the app reads WOFF2.",
);

/** The styles of KaTeX, with the fonts inside. */
function mathStyles() {
  const place = path.join(folder("katex"), "dist");
  const { bytes, origin } = copy("katex", "dist/katex.min.css");
  const { result, count } = replaceCounted(
    bytes.toString(),
    /src:url\(([^)]+\.woff2)\) format\("woff2"\)[^;}]*/g,
    (_, file) => {
      const font = readFileSync(path.join(place, file)).toString("base64");
      return `src:url(data:font/woff2;base64,${font}) format("woff2")`;
    },
  );
  if (!count) throw new Error("katex.min.css changed; check how it names its fonts");
  return { css: result, origin, count };
}

function licenses(places) {
  const texts = places.map((place) => {
    const { name, version, license } = JSON.parse(readFileSync(path.join(place, "package.json"), "utf8"));
    const texts = readdirSync(place)
      .sort()
      .filter((file) => /^(licen[cs]e|notice|copying|third_party_notices)/i.test(file))
      .map((file) => readFileSync(path.join(place, file), "utf8").trim());
    // This one only has a line in its description.
    if (name === "format" && !license) return `# format ${version} (MIT)\n\nCopyright 2010 - 2014 Sami Samhuri`;
    if (typeof license !== "string" || !texts.length) throw new Error(`Check the license of ${name}`);
    return [`# ${name} ${version} (${license})`, ...texts].join("\n\n");
  });
  return assembled(`${[...new Set(texts)].join("\n\n")}\n`, "", places);
}

export async function editorPacks() {
  const editor = await bundle({ file: "frame/main.ts" });
  const math = await bundle({ entry: 'export { default } from "katex";' });
  const diagrams = await bundle({ entry: 'export { default } from "mermaid";' });
  const styles = mathStyles();
  const pack = (name, code, origin) => ({
    file: `server/vendor/engines/${name}.json`,
    format: "gzip",
    entries: { "engine.js": { bytes: Buffer.from(code), origin } },
  });
  return [
    pack("editor", editor.code, editor.origin),
    pack(
      "math",
      `${math.code}
const style = document.createElement("style");
style.textContent = ${JSON.stringify(styles.css)};
document.head.append(style);
return engine.default;`,
      {
        ...math.origin,
        changes: [...math.origin.changes, [FONTS, styles.count]],
        around: "The styles of KaTeX and the code that adds them to the page follow the bundle.",
      },
    ),
    pack("diagrams", `${diagrams.code}\nreturn engine.default;`, {
      ...diagrams.origin,
      around: "The line `return engine.default;` follows the bundle.",
    }),
    {
      file: "server/vendor/engines/LICENSES-editor.md",
      format: "file",
      entries: { "": licenses([...new Set([...editor.read, ...math.read, ...diagrams.read])].sort()) },
    },
  ];
}
