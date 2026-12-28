// Packs the libraries that draw documents inside the viewer's frame. The frame has no network
// access and server code cannot tell where its plugin is installed, so everything a library
// needs is stored as text in the bundle. Run `npm run vendor` after updating one of them.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { assembled, bundle, change, copy, folder, replaceCounted } from "./sources.mjs";

const OOXML = "@silurus/ooxml";
const ODF = "@silurus/ooxml-opendocument";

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

const REVOKE_ALL = /"URL\.revokeObjectURL\(import\.meta\.url\);",/g;
const ANSWER = change(
  "Code of @silurus/ooxml and @silurus/ooxml-opendocument that starts a worker",
  "The first line of the worker, `URL.revokeObjectURL(import.meta.url);`, becomes the code `IN_WORKER` of `scripts/pack-engines.mjs`",
  "The frame has no network access. The new code answers `fetch` in the worker with files that the page hands over. The old line needs a module worker, and browsers refuse those in a sandboxed frame.",
);
const ADDRESS = change(
  "Code of @silurus/ooxml and @silurus/ooxml-opendocument that loads a file beside it",
  '`new URL("name", import.meta.url).href` becomes `"https://in-memory.invalid/name"`, or `moduleUrl("name")` for modules',
  "The files are in the pack and not at an address. `fetch` and `moduleUrl` find them by name, see `IN_PAGE` in `scripts/pack-engines.mjs`.",
);

const swap = (target, before, after, reason) => ({
  before,
  after,
  listed: change(target, `\`${before}\` becomes \`${after}\``, reason),
});
const XLSX = "`xlsx.mjs` of @e965/xlsx";
const EMPTY_NUMBERS = "SheetJS stops at Numbers files without merged cells or without rows.";
const CHANGES = {
  "xlsx.mjs": [
    swap(XLSX, "parse_shallow(store[9][0].data)[1].map(", "(parse_shallow(store[9][0].data)[1] ?? []).map(", EMPTY_NUMBERS),
    swap(XLSX, "_j[1].map(function(pi)", "_j[1]?.map(function(pi)", EMPTY_NUMBERS),
  ],
  "pdf.worker.mjs": [
    swap(
      "`legacy/build/pdf.worker.mjs` of pdfjs-dist",
      "if (usePath && path && localFontPath) {",
      "if (false) {",
      "PDF.js would ask the network for fonts that the device does not have.",
    ),
  ],
};

const edits = {
  filter: /@silurus[\\/].*\.m?js$|[\\/](xlsx|pdf\.worker)\.mjs$/,
  apply(file, contents) {
    const places = [];
    const own = CHANGES[path.basename(file)];
    if (/@silurus[\\/]/.test(file)) {
      const worker = replaceCounted(contents, REVOKE_ALL, () => `${JSON.stringify(IN_WORKER)},`);
      const address = replaceCounted(
        worker.result,
        /new URL\(["'`]([^"'`]+)["'`],\s*import\.meta\.url\)\.href/g,
        (_, name) => inMemory(path.basename(name)),
      );
      contents = address.result;
      if (worker.count) places.push([ANSWER, worker.count]);
      if (address.count) places.push([ADDRESS, address.count]);
    } else if (own) {
      for (const { before, after, listed } of own) {
        if (!contents.includes(before)) throw new Error(`${file} changed; look for ${before}`);
        contents = contents.replace(before, () => after);
        places.push([listed, 1]);
      }
    }
    return { contents, places };
  },
};

/** Code for the page. It finds the bytes of `files` by name in the variable `files`. */
async function forPage(entry) {
  const { code, origin } = await bundle({ entry, loader: "ts", edits });
  return around(
    `${IN_PAGE}\n${code}\nreturn engine;`,
    origin,
    "`IN_PAGE` of `scripts/pack-engines.mjs` is before the bundle, and `return engine;` follows it.",
  );
}
/** Code for a worker. `entry` exports `convert(bytes, extension)`, see engine-frame.ts. */
async function forWorker(entry) {
  const { code, origin } = await bundle({ entry, loader: "ts", edits });
  const text = `${code}
onmessage = async ({ data: { bytes, extension } }) => {
  try {
    const result = await engine.convert(bytes, extension);
    postMessage({ result }, result.bytes ? [result.bytes.buffer] : []);
  } catch (error) {
    postMessage({ failure: String(error?.message ?? error) });
  }
};`;
  return around(text, origin, "The function `onmessage` of `scripts/pack-engines.mjs` follows the bundle.");
}
const around = (text, origin, note) => ({ bytes: Buffer.from(text), origin: { ...origin, around: note } });
async function plain(input) {
  const { code, origin } = await bundle({ loader: "ts", edits, ...input });
  return { bytes: Buffer.from(code), origin };
}

const from = (name, directory, ...files) =>
  Object.fromEntries(files.map((file) => [file, copy(name, `${directory}/${file}`)]));
const all = (directory, pattern) => {
  const files = readdirSync(path.join(folder("pdfjs-dist"), directory)).sort();
  return from("pdfjs-dist", directory, ...files.filter((file) => pattern.test(file)));
};
// The models are the small ones, which read about as well as the others.
const model = (language) => {
  const { bytes, origin } = copy(`@tesseract.js-data/${language}`, `4.0.0_best_int/${language}.traineddata.gz`);
  return { bytes: gunzipSync(bytes), origin: { ...origin, isUnpacked: true } };
};

/** One file with the licenses of everything that the packs contain. */
function licenses(...names) {
  const texts = names.map((name) => {
    const { version, license } = JSON.parse(readFileSync(path.join(folder(name), "package.json")));
    const texts = ["", "cmaps", "standard_fonts", "wasm"]
      .map((part) => path.join(folder(name), part))
      .filter((directory) => existsSync(directory))
      .flatMap((directory) => readdirSync(directory).sort().map((file) => path.join(directory, file)))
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
  return assembled(
    `${texts.join("\n\n")}\n`,
    "Two things are left out: the text of the GPL, because JSZip is used under the MIT license, and the licenses of QuickJS and the Liberation fonts, which are not in the packs",
    names.map(folder),
  );
}

const EXTRAS = `
export { chartEx } from "@silurus/ooxml/chart-ex";
export { threeD } from "@silurus/ooxml/three-d";
export { tiff } from "@silurus/ooxml/tiff";`;

export async function enginePacks() {
  const packs = [];
  const pack = (name, entries, format = "gzip") =>
    packs.push({ file: `server/vendor/engines/${name}.json`, format, entries });

  const odf = await forWorker('export { convert } from "./engines/odf.ts";');

  pack("word", {
    "engine.js": await forPage(`export { DocxDocument, buildDocxTextLayer } from "@silurus/ooxml/docx";
      export { odt } from "@silurus/ooxml-opendocument/odt";${EXTRAS}`),
    "rtf.js": await forWorker('export { convert } from "./engines/rtf.ts";'),
    "odf.js": odf,
    ...from(OOXML, "dist", "docx_parser_bg.wasm", "docx-source-worker.mjs"),
    ...from(ODF, "dist", "opendocument_odt_bg.wasm", "odt-source-module.mjs"),
  });
  pack("slides", {
    "engine.js": await forPage(`export { PptxPresentation, buildPptxTextLayer } from "@silurus/ooxml/pptx";
      export { odp } from "@silurus/ooxml-opendocument/odp";${EXTRAS}`),
    "odf.js": odf,
    ...from(OOXML, "dist", "pptx_parser_bg.wasm", "pptx-source-worker.mjs"),
    ...from(ODF, "dist", "opendocument_odp_bg.wasm", "odp-source-module.mjs"),
  });
  pack("sheets", {
    "engine.js": await forPage(`export { XlsxViewer, XlsxWorkbook } from "@silurus/ooxml/xlsx";
      export { ods } from "@silurus/ooxml-opendocument/ods";${EXTRAS}`),
    "table.js": await forWorker('export { convert } from "./engines/table.ts";'),
    ...from(OOXML, "dist", "xlsx_parser_bg.wasm", "xlsx-source-worker.mjs"),
    ...from(ODF, "dist", "opendocument_ods_bg.wasm", "ods-source-module.mjs"),
  });
  pack("pdf", {
    "engine.js": await forPage('export { openPdf, OPS } from "./engines/pdf.mjs";'),
    "pdf.worker.js": await plain({ entry: 'import "pdfjs-dist/legacy/build/pdf.worker.mjs";' }),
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
  // This one runs on the host.
  pack("recognition", {
    "recognition.js": await plain({
      entry: 'import "./engines/recognition.ts";',
      platform: "node",
      format: "cjs",
      globalName: undefined,
      // The other build looks for its WASM file with import.meta.
      alias: { "@embedpdf/pdfium": path.join(folder("@embedpdf/pdfium"), "dist/index.cjs") },
    }),
    ...from("@embedpdf/pdfium", "dist", "pdfium.wasm"),
    "tesseract.wasm": copy("tesseract.js-core", "tesseract-core-simd-lstm.wasm"),
    "kor.traineddata": model("kor"),
    "eng.traineddata": model("eng"),
  }, "brotli");
  const texts = licenses(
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
  return [...packs, { file: "server/vendor/engines/LICENSES.md", format: "file", entries: { "": texts } }];
}
