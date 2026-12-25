// Runs PDF.js inside the viewer's frame, which has no network access. `files` holds its data by
// name. Its engine for scripts in documents is left out.
import { getDocument, PDFWorker } from "pdfjs-dist/legacy/build/pdf.mjs";

export { OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

/* global files */
class FromMemory {
  async fetch({ filename }) {
    if (!files[filename]) throw new Error(`${filename} is missing`);
    // It is handed over to the worker, so this has to be a copy.
    return files[filename].slice();
  }
}

export function openPdf(data) {
  const url = URL.createObjectURL(new Blob([files["pdf.worker.js"]], { type: "text/javascript" }));
  const port = new globalThis.Worker(url);
  URL.revokeObjectURL(url);
  const worker = new PDFWorker({ port });
  const loading = getDocument({
    data,
    worker,
    BinaryDataFactory: FromMemory,
    cMapUrl: "memory/",
    standardFontDataUrl: "memory/",
    wasmUrl: "memory/",
    useWorkerFetch: false,
    isEvalSupported: false,
    enableXfa: false,
    useSystemFonts: true,
  });
  return {
    document: loading.promise,
    close: async () => {
      await loading.destroy();
      worker.destroy();
      port.terminate();
    },
  };
}
