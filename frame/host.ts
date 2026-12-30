import type { Env, Libraries } from "./editor/env";
import { fromBase64, toBase64 } from "./sync";

/** A message can hold 4 MB. A multiple of 3 bytes gives base64 without padding in between. */
const PART_BYTES = 2_100_000;

export type Message = Record<string, unknown> & { type: string };

export const post = (message: Record<string, unknown>) => window.parent.postMessage(message, "*");

/** Puts things that came in several messages together. */
export function collector(): (message: Message) => Uint8Array<ArrayBuffer> | null {
  const parts = new Map<unknown, Uint8Array<ArrayBuffer>[]>();
  return ({ id, index, data, last }) => {
    if (index === 0) parts.set(id, []);
    const list = parts.get(id);
    if (!list) return null;
    list.push(fromBase64(data as string));
    if (!last) return null;
    parts.delete(id);
    const result = new Uint8Array(list.reduce((sum, part) => sum + part.length, 0));
    list.reduce((offset, part) => {
      result.set(part, offset);
      return offset + part.length;
    }, 0);
    return result;
  };
}

interface Reply {
  bytes: Uint8Array<ArrayBuffer>;
  /** What the bytes are, or the name that a new file got. */
  detail: string;
}

let asked = 0;
const waiting = new Map<number, { resolve(reply: Reply): void; reject(error: Error): void }>();
const collect = collector();

/** Asks the app for something that the frame has no access to. */
function ask(what: string, values: Record<string, unknown>, bytes?: Uint8Array): Promise<Reply> {
  asked += 1;
  const id = asked;
  for (let start = 0; bytes && start < bytes.length; start += PART_BYTES) {
    post({ type: "bytes", id, index: start / PART_BYTES, data: toBase64(bytes.subarray(start, start + PART_BYTES)) });
  }
  post({ type: "ask", id, what, ...values });
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
}

export function answer(message: Message): void {
  const id = message.id as number;
  const asker = waiting.get(id);
  if (!asker) return;
  if (message.error !== undefined) {
    waiting.delete(id);
    asker.reject(new Error(message.error as string));
    return;
  }
  const bytes = collect(message);
  if (!bytes) return;
  waiting.delete(id);
  asker.resolve({ bytes, detail: message.detail as string });
}

export async function unzip(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).text();
}

const libraries = new Map<string, Promise<unknown>>();
const images = new Map<string, Promise<string>>();
const MAX_IMAGE = 20_000_000;
const MAX_WATCHED = 500;
const isRemote = (source: string) => /^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(source) && !/^file:/i.test(source);

/** The images whose files the app watches, all that the document had since it was opened. */
const watched = new Set<string>();
let watching = 0;

function watch(source: string): void {
  if (watched.has(source) || watched.size === MAX_WATCHED) return;
  watched.add(source);
  clearTimeout(watching);
  watching = window.setTimeout(() => post({ type: "images", sources: [...watched] }), 300);
}

/** Loads an image again, because its file is another one now. */
export function refreshImage(source: string): void {
  void images.get(source)?.then(URL.revokeObjectURL, () => {});
  images.delete(source);
  for (const element of document.querySelectorAll<HTMLElement>("[data-source]")) {
    if (element.dataset.source === source) element.dispatchEvent(new Event("refresh"));
  }
}

export function createEnv(options: {
  t: Env["t"];
  isDark(): boolean;
  hasWebImages(): boolean;
  hasLineBreaks(): boolean;
  open(address: string): void;
}): Env {
  return {
    t: options.t,
    open: options.open,
    get isDark() {
      return options.isDark();
    },
    get hasLineBreaks() {
      return options.hasLineBreaks();
    },
    isBlocked: (source) => isRemote(source) && !options.hasWebImages(),
    image(source) {
      if (/^data:image\//i.test(source)) return Promise.resolve(source);
      if (!isRemote(source)) watch(source);
      const known = images.get(source);
      if (known) return known;
      const image = ask("image", { source, isAllowed: true }).then(({ bytes, detail }) =>
        URL.createObjectURL(new Blob([bytes], { type: detail })),
      );
      images.set(source, image);
      image.catch(() => images.delete(source));
      return image;
    },
    async addImage(file) {
      if (file.size > MAX_IMAGE) throw new Error(options.t("imageTooLarge"));
      const bytes = new Uint8Array(await file.arrayBuffer());
      return (await ask("addImage", { name: file.name }, bytes)).detail;
    },
    library<Name extends keyof Libraries>(name: Name): Promise<Libraries[Name]> {
      let library = libraries.get(name);
      if (!library) {
        library = ask("library", { name })
          .then(({ bytes }) => unzip(bytes))
          .then((code) => new Function(code)() as unknown);
        libraries.set(name, library);
        library.catch(() => libraries.delete(name));
      }
      return library as Promise<Libraries[Name]>;
    },
  };
}
