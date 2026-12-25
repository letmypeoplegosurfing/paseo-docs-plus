// Text recognition for hosts other than Macs. It runs in a worker of the host: PDFium draws a page
// and Tesseract reads it. It gets the same jobs and gives the same answers as server/vision.ts.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { init } from "@embedpdf/pdfium";
import loadTesseract from "tesseract.js-core/tesseract-core-simd-lstm.js";
import type { ReaderJob, ReaderReply } from "../server/recognition";
import type { RecognizedWord } from "../shared/recognition";

const { files } = workerData as { files: Record<string, Uint8Array> };
const LANGUAGES = ["kor", "eng"];
/** One column of text of different sizes. The modes that also look for vertical text break Korean. */
const SINGLE_COLUMN = "4";
const NEURAL_NETWORK = 1;
/** Words with a lower confidence, in percent, are mostly specks and lines. */
const MIN_CONFIDENCE = 30;
const GRAY = 1;

interface Picture {
  width: number;
  height: number;
  /** A byte per dot. */
  dots: Uint8Array;
}

const pdfium = (async () => {
  const library = await init({ wasmBinary: files["pdfium.wasm"].slice().buffer });
  library.PDFiumExt_Init();
  return library;
})();
const tesseract = (async () => {
  const library = await loadTesseract({ wasmBinary: files["tesseract.wasm"], print() {}, printErr() {} });
  for (const language of LANGUAGES) {
    library.FS.writeFile(`/${language}.traineddata`, files[`${language}.traineddata`]);
  }
  const reader = new library.TessBaseAPI();
  if (reader.Init("/", LANGUAGES.join("+"), NEURAL_NETWORK)) throw new Error("Tesseract did not start");
  reader.SetVariable("tessedit_pageseg_mode", SINGLE_COLUMN);
  return { library, reader };
})();

let open = { version: "", document: 0, memory: 0 };

async function draw({ path: file, version, page: index, dpi, maxSide }: ReaderJob): Promise<Picture> {
  const library = await pdfium;
  // The types leave out the memory.
  const heap = library.pdfium as typeof library.pdfium & { HEAPU8: Uint8Array };
  if (open.version !== version) {
    if (open.document) library.FPDF_CloseDocument(open.document);
    if (open.memory) heap.wasmExports.free(open.memory);
    const bytes = readFileSync(file);
    const memory = heap.wasmExports.malloc(bytes.length);
    heap.HEAPU8.set(bytes, memory);
    open = { version, document: library.FPDF_LoadMemDocument(memory, bytes.length, ""), memory };
  }
  if (!open.document) {
    open.version = "";
    throw new Error("The PDF file cannot be read");
  }
  const page = library.FPDF_LoadPage(open.document, index);
  if (!page) throw new Error("The page is missing");
  const across = library.FPDF_GetPageWidthF(page);
  const down = library.FPDF_GetPageHeightF(page);
  const scale = Math.min(dpi / 72, maxSide / Math.max(across, down));
  const width = Math.max(1, Math.round(across * scale));
  const height = Math.max(1, Math.round(down * scale));
  const bitmap = library.FPDFBitmap_CreateEx(width, height, GRAY, 0, 0);
  library.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
  library.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 0);
  const start = library.FPDFBitmap_GetBuffer(bitmap);
  const stride = library.FPDFBitmap_GetStride(bitmap);
  const dots = new Uint8Array(width * height);
  for (let row = 0; row < height; row += 1) {
    dots.set(heap.HEAPU8.subarray(start + row * stride, start + row * stride + width), row * width);
  }
  library.FPDFBitmap_Destroy(bitmap);
  library.FPDF_ClosePage(page);
  return { width, height, dots };
}

/** Removes specks, which Tesseract would take for letters. Without specks, it changes nothing. */
function clean(picture: Picture): Picture {
  const { width, height, dots } = picture;
  const smooth = new Uint8Array(dots);
  const near = new Uint8Array(9);
  let difference = 0;
  let paper = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const at = y * width + x;
      let count = 0;
      // The median of a dot and its neighbors. Sorting by insertion is quick for nine numbers.
      for (let row = at - width; row <= at + width; row += width) {
        for (let dot = row - 1; dot <= row + 1; dot += 1) {
          const value = dots[dot];
          let place = count;
          for (; place > 0 && near[place - 1] > value; place -= 1) near[place] = near[place - 1];
          near[place] = value;
          count += 1;
        }
      }
      smooth[at] = near[4];
      if (near[4] > 200) {
        difference += Math.abs(near[4] - dots[at]);
        paper += 1;
      }
    }
  }
  return difference > paper * 4 ? { width, height, dots: smooth } : picture;
}

async function read(picture: Picture): Promise<RecognizedWord[]> {
  const { library, reader } = await tesseract;
  const { width, height, dots } = clean(picture);
  library.FS.writeFile("/input", Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`), dots]));
  if (reader.SetImageFile(1, 0) === 1) throw new Error("Tesseract could not read the picture");
  reader.Recognize(null);
  // Columns: level, page, block, paragraph, line, word, left, top, width, height, confidence, text.
  const rows = reader.GetTSVText().split("\n").map((row) => row.split("\t"));
  const part = (value: number) => Math.round(value * 1e5) / 1e5;
  return rows
    .filter((row) => row[11]?.trim() && Number(row[10]) >= MIN_CONFIDENCE)
    .map((row): RecognizedWord => {
      const [left, top, across, down] = row.slice(6, 10).map(Number);
      const right = part((left + across) / width);
      const x = part(left / width);
      const y = part(top / height);
      return [row[11].trim().normalize("NFC"), x, y, right, y, x, part((top + down) / height)];
    });
}

async function answer(job: ReaderJob): Promise<ReaderReply> {
  try {
    const picture = await draw(job);
    const key = `tesseract-${createHash("sha256").update(picture.dots).digest("base64url")}`;
    if (existsSync(path.join(job.known, `${key}.json`))) return { key };
    return { key, words: await read(picture) };
  } catch (error) {
    return { failure: error instanceof Error ? error.message : String(error) };
  }
}

parentPort?.on("message", async (job: ReaderJob) => parentPort?.postMessage(await answer(job)));
