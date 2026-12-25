/**
 * For the frame's script. `packs` are outputs of `loadEngineRpc`.
 * - `engine` resolves to the library in `engine.js`.
 * - `convert(file, bytes, extension)` runs another file of the packs in a worker, which keeps the
 *   page usable. It resolves to what the file returns, usually `{ bytes, note }`.
 * - `prepare(bytes)` is what a format does before its engine opens the file, see `prepareWith`.
 */
export const engineScript = (packs: Record<string, string>[]) => `
const unpacked = (async () => {
  const files = {};
  const packed = Object.entries(${JSON.stringify(Object.assign({}, ...packs))});
  await Promise.all(packed.map(async ([name, text]) => {
    const stream = new Blob([fromBase64(text)]).stream().pipeThrough(new DecompressionStream("gzip"));
    files[name] = new Uint8Array(await new Response(stream).arrayBuffer());
  }));
  return files;
})();
const engine = unpacked.then((files) =>
  new Function("files", new TextDecoder().decode(files["engine.js"]))(files));
async function convert(file, bytes, extension) {
  const url = URL.createObjectURL(new Blob([(await unpacked)[file]], { type: "text/javascript" }));
  const worker = new Worker(url);
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data: { result, failure } }) =>
        result ? resolve(result) : reject(new Error(failure));
      worker.onerror = (event) => reject(new Error(event.message || "The file could not be read"));
      worker.postMessage({ bytes, extension }, [bytes.buffer]);
    });
  } finally {
    worker.terminate();
    URL.revokeObjectURL(url);
  }
}
const startsWith = (bytes, text) => [...text].every((letter, index) => bytes[index] === letter.charCodeAt(0));
const OLE = "\\u00d0\\u00cf\\u0011\\u00e0";
/** Tells the panel why a file cannot be shown. */
async function postFailure(error, file) {
  const reason = String(error?.message ?? error);
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Office keeps documents with a password in such a container, under this name.
  const isProtected = /password|encrypt|decrypt/i.test(reason)
    || (startsWith(bytes, OLE) && new TextDecoder("utf-16le").decode(bytes).includes("EncryptedPackage"));
  const kind = !bytes.length ? "empty"
    : isProtected ? "protected"
    : /-----BEGIN |^ssh-/m.test(new TextDecoder().decode(bytes.subarray(0, 2000))) ? "secret"
    : "unreadable";
  post({ type: "result", failure: { kind, reason } });
}`;

/** Defines `prepare`, which resolves to `{ bytes, note }`. Without a file, it changes nothing. */
export const prepareWith = (file?: string, extension?: string) =>
  file
    ? `
const prepare = async (bytes) => {
  let file = ${JSON.stringify(file)};
  // Programs also store other formats under the names of Office's.
  const files = await unpacked;
  if (files["rtf.js"] && startsWith(bytes, "{\\\\rtf")) file = "rtf.js";
  else if (files["spreadsheet.js"] && ![OLE, "PK"].some((start) => startsWith(bytes, start))) file = "spreadsheet.js";
  return convert(file, bytes, ${JSON.stringify(extension)});
};`
    : `
const prepare = async (bytes) => ({ bytes });`;
