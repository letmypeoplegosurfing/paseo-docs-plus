// What the packs are made of. Everything that a pack contains is read or bundled here, so that
// server/vendor/SOURCES.md can name the origin of each part.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

export const root = fileURLToPath(new URL("..", import.meta.url));

/** Packages of package-lock.json by name and version. */
const locked = new Map(
  Object.entries(JSON.parse(readFileSync(path.join(root, "package-lock.json"), "utf8")).packages)
    .filter(([place]) => place)
    .map(([place, { name, version, integrity }]) => [
      `${name ?? place.replace(/^.*node_modules\//, "")}@${version}`,
      integrity,
    ]),
);

/** The folder of an installed package. In a workspace, packages are in a folder further up. */
export function folder(name) {
  for (let base = root; ; base = path.dirname(base)) {
    const place = path.join(base, "node_modules", name);
    try {
      readFileSync(path.join(place, "package.json"));
      return place;
    } catch {}
    if (base === path.dirname(base)) throw new Error(`${name} is not installed. Run npm ci`);
  }
}

/** Name, version and checksum of the package in a folder. */
export function packageIn(place) {
  const { name, version } = JSON.parse(readFileSync(path.join(place, "package.json"), "utf8"));
  const integrity = locked.get(`${name}@${version}`);
  if (!integrity) throw new Error(`${name} ${version} is not in package-lock.json. Run npm ci`);
  return { name, version, integrity };
}

/** A file of a package as it is. */
export function copy(name, file) {
  const place = folder(name);
  const bytes = readFileSync(path.join(place, file));
  return { bytes, origin: { kind: "copy", files: [{ ...packageIn(place), file }], changes: [] } };
}

/** Texts that were put together from files of several packages, such as licenses. */
export const assembled = (text, note, places) => ({
  bytes: Buffer.from(text),
  origin: { kind: "assembled", note, packages: places.map(packageIn) },
});

/** Splits a path at the innermost package. Our own files have no package. */
function split(file) {
  const [place] = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(file) ?? [];
  return { place: place && path.resolve(root, place), file: place ? file.slice(place.length + 1) : file };
}

/** Options that all bundles share. SOURCES.md names them, and what a bundle has in addition. */
export const OPTIONS = {
  bundle: true,
  minify: true,
  format: "iife",
  globalName: "engine",
  target: "es2022",
  legalComments: "none",
};

/**
 * Bundles with esbuild. `edits` changes the code of libraries: for files that match its `filter`,
 * its function `apply` returns the new code and how often each change was made.
 */
export async function bundle({ entry, file, loader = "js", edits, ...own }) {
  const applied = new Map();
  const editing = {
    name: "edits",
    setup(builder) {
      builder.onLoad({ filter: edits?.filter ?? /^$/ }, ({ path: place }) => {
        const { contents, places } = edits.apply(place, readFileSync(place, "utf8"));
        applied.set(path.relative(root, place).replaceAll("\\", "/"), places);
        return { contents, loader: "js" };
      });
    },
  };
  const { outputFiles, metafile } = await build({
    ...OPTIONS,
    ...(file ? { entryPoints: [file] } : { stdin: { contents: entry, resolveDir: root, loader } }),
    write: false,
    metafile: true,
    absWorkingDir: root,
    logLevel: "error",
    logOverride: { "empty-import-meta": "silent" },
    plugins: edits ? [editing] : [],
    ...own,
  });
  const [{ inputs }] = Object.values(metafile.outputs);
  const used = Object.keys(inputs).filter((input) => inputs[input].bytesInOutput);
  const changes = new Map();
  for (const input of used) {
    for (const [change, count] of applied.get(input) ?? []) changes.set(change, (changes.get(change) ?? 0) + count);
  }
  const places = (files) => [...new Set(files.map((input) => split(input).place).filter(Boolean))].sort();
  return {
    code: outputFiles[0].text,
    /** Folders of all packages that were read, also of those without code in the bundle. */
    read: places(Object.keys(metafile.inputs)),
    origin: {
      kind: "bundle",
      entry: file ? `\`${file}\`` : `\`${entry.replace(/\s+/g, " ").trim()}\``,
      options: describeOptions(own),
      own: used.filter((input) => !split(input).place && input !== "<stdin>").sort(),
      packages: places(used).map(packageIn).sort((a, b) => (a.name < b.name ? -1 : 1)),
      changes: [...changes],
      around: "",
    },
  };
}

function describeOptions({ alias, ...options }) {
  const texts = Object.entries(options).map(([name, value]) => `${name} ${value ?? "none"}`);
  for (const [name, place] of Object.entries(alias ?? {})) {
    texts.push(`${name} is read from ${split(place.replaceAll("\\", "/")).file}`);
  }
  return texts;
}

/** A change to the code of a library. All of them are listed in SOURCES.md. */
export const change = (target, what, reason) => ({ target, what, reason });

export function replaceCounted(text, before, after) {
  let count = 0;
  const result = text.replace(before, (...found) => {
    count += 1;
    return typeof after === "function" ? after(...found) : after;
  });
  return { result, count };
}

const END = change(
  "Scripts that are put into a page",
  "`</script` becomes `<\\/script`, and `<!--` becomes `<\\!--`",
  "These texts would end the script element. In JavaScript texts, both spellings mean the same.",
);
/** Makes code safe inside of a script element. */
export function forScriptElement(code) {
  const ends = replaceCounted(code, /<\/script/gi, "<\\/script");
  const comments = replaceCounted(ends.result, /<!--/g, "<\\!--");
  const count = ends.count + comments.count;
  return { code: comments.result, changes: count ? [[END, count]] : [] };
}
