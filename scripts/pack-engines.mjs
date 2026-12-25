// Packs the libraries that draw documents inside the viewer's frame. The frame has no network
// access and server code cannot tell where its plugin is installed, so everything a library
// needs is stored as text in the bundle. Run `npm run vendor` after updating one of them.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gunzipSync, gzipSync } from "node:zlib";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const vendor = new URL("../server/vendor/engines/", import.meta.url);
mkdirSync(vendor, { recursive: true });

/** The folder of an installed package. */
export function folder(name) {
  for (const base of require.resolve.paths(name)) {
    try {
      readFileSync(path.join(base, name, "package.json"));
      return path.join(base, name);
    } catch {}
  }
  throw new Error(`${name} is not installed`);
}

const OOXML = path.join(folder("@silurus/ooxml"), "dist");
const ODF = path.join(folder("@silurus/ooxml-opendocument"), "dist");

/**
 * An address for a file that the libraries expect next to their code. `fetch` answers it from
 * memory, see FILES. Imports have no such replacement, so modules get the address of a blob.
 */
const inMemory = (file) =>
  file.endsWith(".mjs") ? `moduleUrl("${file}")` : `"https://in-memory.invalid/${file}"`;

// Both the page and its workers replace `fetch`, because the frame's policy forbids even
// addresses of data that it already has.
const FILES = `
const fetchFile = async (files, url) => {
  const bytes = (await files)[new URL(url).pathname.slice(1)];
  if (!bytes) throw new TypeError("No network access");
  return new Response(bytes, { headers: { "content-type": "application/wasm" } });
};`;
const IN_WORKER = `${FILES}
const inMemory = new Promise((resolve) => addEventListener("message", function take(event) {
  if (!event.data?.inMemory) return;
  event.stopImmediatePropagation();
  removeEventListener("message", take);
  resolve(event.data.inMemory);
}));
self.fetch = (url) => fetchFile(inMemory, url);
`;
const IN_PAGE = `${FILES}
const fetch = (url) => fetchFile(files, url);
const moduleUrl = (name) =>
  files[name] && URL.createObjectURL(new Blob([files[name]], { type: "text/javascript" }));
// Browsers refuse module workers in a sandboxed frame. Others work, and can import modules too.
const Worker = class extends self.Worker {
  constructor(url) {
    super(url);
    this.postMessage({ inMemory: files });
  }
};`;

const REVOKE = '"URL.revokeObjectURL(import.meta.url);",';
const fromMemory = {
  name: "from-memory",
  setup(builder) {
    builder.onLoad({ filter: /@silurus[\\/].*\.m?js$/ }, ({ path: file }) => {
      let contents = readFileSync(file, "utf8");
      contents = contents.replaceAll(REVOKE, `${JSON.stringify(IN_WORKER)},`);
      contents = contents.replace(
        /new URL\(["'`]([^"'`]+)["'`],\s*import\.meta\.url\)\.href/g,
        (_, name) => inMemory(path.basename(name)),
      );
      return { contents, loader: "js" };
    });
  },
};

const CHANGES = {
  // SheetJS stops at Numbers files without merged cells or without rows.
  "xlsx.mjs": [
    ["parse_shallow(store[9][0].data)[1].map(", "(parse_shallow(store[9][0].data)[1] ?? []).map("],
    ["_j[1].map(function(pi)", "_j[1]?.map(function(pi)"],
  ],
  // PDF.js would ask the network for fonts that the device does not have.
  "pdf.worker.mjs": [["if (usePath && path && localFontPath) {", "if (false) {"]],
};
const changed = {
  name: "changed",
  setup(builder) {
    builder.onLoad({ filter: /[\\/](xlsx|pdf\.worker)\.mjs$/ }, ({ path: file }) => {
      let contents = readFileSync(file, "utf8");
      for (const [before, after] of CHANGES[path.basename(file)]) {
        if (!contents.includes(before)) throw new Error(`${file} changed; look for ${before}`);
        contents = contents.replace(before, after);
      }
      return { contents, loader: "js" };
    });
  },
};

async function bundle(entry, options) {
  const { outputFiles } = await build({
    stdin: { contents: entry, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    minify: true,
    format: "iife",
    globalName: "engine",
    target: "es2022",
    legalComments: "none",
    logLevel: "error",
    logOverride: { "empty-import-meta": "silent" },
    plugins: [fromMemory, changed],
    ...options,
  });
  return outputFiles[0].text;
}

/** Code for the page. It finds the bytes of `files` by name in the variable `files`. */
const forPage = async (entry) => `${IN_PAGE}\n${await bundle(entry)}\nreturn engine;`;
/** Code for a worker. `entry` exports `convert(bytes, extension)`, see engine-frame.ts. */
const forWorker = async (entry) => `${await bundle(entry)}
onmessage = async ({ data: { bytes, extension } }) => {
  try {
    const result = await engine.convert(bytes, extension);
    postMessage({ result }, result.bytes ? [result.bytes.buffer] : []);
  } catch (error) {
    postMessage({ failure: String(error?.message ?? error) });
  }
};`;

const gzip = (bytes) => gzipSync(bytes, { level: 9 });
/** Smaller, but only the host can unpack it. */
const brotli = (bytes) =>
  brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24 },
  });
function pack(name, files, compress = gzip) {
  const packed = {};
  for (const [file, bytes] of Object.entries(files)) {
    packed[file] = compress(bytes).toString("base64");
  }
  const text = JSON.stringify(packed);
  writeFileSync(new URL(`${name}.json`, vendor), text);
  console.log(name, `${(text.length / 1e6).toFixed(2)} MB`);
}

/** One file with the licenses of everything that the packs contain. */
function writeLicenses(...names) {
  const texts = names.map((name) => {
    const { version, license } = JSON.parse(readFileSync(path.join(folder(name), "package.json")));
    const texts = ["", "cmaps", "standard_fonts", "wasm"]
      .map((part) => path.join(folder(name), part))
      .filter((directory) => existsSync(directory))
      .flatMap((directory) => readdirSync(directory).map((file) => path.join(directory, file)))
      .filter((file) => /^(licen[cs]e|notice|third_party_notices)/i.test(path.basename(file)))
      .filter((file) => !/quickjs|liberation/i.test(file))
      .map((file) => readFileSync(file, "utf8").trim());
    return [`# ${name} ${version} (${license})`, ...texts].join("\n\n");
  });
  // JSZip can be used under one of two licenses, and this is the MIT one.
  const inside = readFileSync(
    path.join(folder("@file-viewer/renderer-iwork"), "dist/workers.THIRD_PARTY_LICENSES.txt"),
    "utf8",
  );
  const withoutGpl = inside.replace(/^GPL version 3\n=+\n[\s\S]*?(?=^={20,}$)/m, "");
  if (/GNU GENERAL PUBLIC LICENSE/.test(withoutGpl)) throw new Error("Check the license of JSZip");
  texts.push(`# Parts of @file-viewer/renderer-iwork\n\n${withoutGpl.trim()}`);
  writeFileSync(new URL("LICENSES.md", vendor), `${texts.join("\n\n")}\n`);
}

const from = (directory, ...names) =>
  Object.fromEntries(names.map((name) => [name, readFileSync(path.join(directory, name))]));
const EXTRAS = `
export { chartEx } from "@silurus/ooxml/chart-ex";
export { threeD } from "@silurus/ooxml/three-d";
export { tiff } from "@silurus/ooxml/tiff";`;

const odf = await forWorker('export { convert } from "./engines/odf.ts";');

pack("word", {
  "engine.js": await forPage(`export { DocxDocument, buildDocxTextLayer } from "@silurus/ooxml/docx";
    export { odt } from "@silurus/ooxml-opendocument/odt";${EXTRAS}`),
  "rtf.js": await forWorker('export { convert } from "./engines/rtf.ts";'),
  "odf.js": odf,
  ...from(OOXML, "docx_parser_bg.wasm", "docx-source-worker.mjs"),
  ...from(ODF, "opendocument_odt_bg.wasm", "odt-source-module.mjs"),
});
pack("slides", {
  "engine.js": await forPage(`export { PptxPresentation, buildPptxTextLayer } from "@silurus/ooxml/pptx";
    export { odp } from "@silurus/ooxml-opendocument/odp";${EXTRAS}`),
  "odf.js": odf,
  ...from(OOXML, "pptx_parser_bg.wasm", "pptx-source-worker.mjs"),
  ...from(ODF, "opendocument_odp_bg.wasm", "odp-source-module.mjs"),
});
pack("sheets", {
  "engine.js": await forPage(`export { XlsxViewer, XlsxWorkbook } from "@silurus/ooxml/xlsx";
    export { ods } from "@silurus/ooxml-opendocument/ods";${EXTRAS}`),
  "table.js": await forWorker('export { convert } from "./engines/table.ts";'),
  ...from(OOXML, "xlsx_parser_bg.wasm", "xlsx-source-worker.mjs"),
  ...from(ODF, "opendocument_ods_bg.wasm", "ods-source-module.mjs"),
});
const PDF = folder("pdfjs-dist");
const all = (name, pattern) => {
  const directory = path.join(PDF, name);
  return from(directory, ...readdirSync(directory).filter((file) => pattern.test(file)));
};
pack("pdf", {
  "engine.js": await forPage('export { openPdf, OPS } from "./engines/pdf.mjs";'),
  "pdf.worker.js": await bundle('import "pdfjs-dist/legacy/build/pdf.worker.mjs";'),
  ...all("cmaps", /\.bcmap$/),
  // For the other standard fonts, devices have their own.
  ...all("standard_fonts", /^Foxit(Symbol|Dingbats)\.pfb$/),
  ...all("wasm", /^(jbig2|openjpeg|qcms_bg)\.wasm$/),
});
pack("office97", {
  "office97.js": await forWorker('export { convert } from "./engines/office97.ts";'),
});
pack("spreadsheet", {
  "spreadsheet.js": await forWorker('export { convert } from "./engines/spreadsheet.ts";'),
});
pack("ppt", { "ppt.js": await forWorker('export { convert } from "./engines/ppt.ts";') });
pack("iwork", { "iwork.js": await forWorker('export { convert } from "./engines/iwork.ts";') });
// This one runs on the host. Its models are the small ones, which read about as well as the others.
const model = (language) => {
  const directory = path.join(folder(`@tesseract.js-data/${language}`), "4.0.0_best_int");
  return gunzipSync(readFileSync(path.join(directory, `${language}.traineddata.gz`)));
};
pack("recognition", {
  "recognition.js": await bundle('import "./engines/recognition.ts";', {
    platform: "node",
    format: "cjs",
    globalName: undefined,
    // The other build looks for its WASM file with import.meta.
    alias: { "@embedpdf/pdfium": path.join(folder("@embedpdf/pdfium"), "dist/index.cjs") },
  }),
  ...from(path.join(folder("@embedpdf/pdfium"), "dist"), "pdfium.wasm"),
  "tesseract.wasm": readFileSync(path.join(folder("tesseract.js-core"), "tesseract-core-simd-lstm.wasm")),
  "kor.traineddata": model("kor"),
  "eng.traineddata": model("eng"),
}, brotli);
writeLicenses(
  "@silurus/ooxml",
  "@silurus/ooxml-opendocument",
  "fflate",
  "@e965/xlsx",
  "reamkit",
  "fast-xml-parser",
  "fast-xml-builder",
  "@nodable/entities",
  "anynum",
  "is-unsafe",
  "path-expression-matcher",
  "strnum",
  "xml-naming",
  "pdfjs-dist",
  "@file-viewer/ppt",
  "@file-viewer/renderer-iwork",
  "@embedpdf/pdfium",
  "tesseract.js-core",
  "@tesseract.js-data/kor",
  "@tesseract.js-data/eng",
);
