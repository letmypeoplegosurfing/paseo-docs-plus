import { lookup } from "node:dns/promises";
import { unwatchFile, watchFile, type Stats } from "node:fs";
import { access, mkdir, open, readdir, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { get } from "node:https";
import { BlockList, isIP } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MARKDOWN_EXTENSIONS, TEXT_EXTENSIONS } from "../shared/text";

const MAX_IMAGE = 20 * 1024 * 1024;
const MAX_TEXT = 1024 * 1024;
const TIMEOUT_MS = 15_000;
const WATCH_MS = 1500;
const OUTSIDE = "The file is outside of the workspace";
/** Where a new image goes, if the document has such a folder next to it. Otherwise the first. */
const IMAGE_FOLDERS = ["assets", "images", "img", "attachments"];

const isInside = (root: string, candidate: string) => {
  const relative = path.relative(root, candidate);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

/** A document from elsewhere only reaches what is next to it. */
const limitOf = (root: string, document: string) => (isInside(root, document) ? root : path.dirname(document));

function decode(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    // A percent sign that is part of the name.
    return name;
  }
}

/**
 * The file that an address in a document leads to. As in Paseo's own Files tab, links that the
 * user made may leave the workspace, but `..` may not.
 */
export function resolveIn(root: string, document: string, address: string): string {
  const folder = path.dirname(document);
  const limit = limitOf(root, document);
  const name = decode(address.split(/[?#]/, 1)[0]);
  // As on GitHub, an address with a slash in front starts at the top.
  const resolved = name.startsWith("/") ? path.join(limit, name) : path.resolve(folder, name);
  if (!name || name.includes("\0") || !isInside(limit, resolved)) {
    throw new Error(OUTSIDE);
  }
  return resolved;
}

const isFile = (file: string) =>
  stat(file).then(
    (stats) => stats.isFile(),
    () => false,
  );

/** The same file with its name as the disk has it. Korean letters can be written in two ways. */
async function similarFile(limit: string, file: string): Promise<string | null> {
  let current = limit;
  for (const part of path.relative(limit, file).split(path.sep)) {
    const names = await readdir(current).catch((): string[] => []);
    const name = names.includes(part) ? part : names.find((other) => other.normalize() === part.normalize());
    if (!name) return null;
    current = path.join(current, name);
  }
  return current;
}

/**
 * The file of an image. Authors write addresses in more ways than for links: with the whole path of
 * a file in the workspace, or with letters that would mean something else in an address.
 */
export async function imageFile(root: string, document: string, source: string): Promise<string> {
  const limit = limitOf(root, document);
  const address = /^file:/i.test(source) ? fileURLToPath(source) : source;
  const [name] = address.split(/[?#]/, 1);
  const names = [decode(name), name, decode(address), address].filter((other) => other && !other.includes("\0"));
  const files = names.flatMap((other) =>
    other.startsWith("/") ? [path.join(limit, other), other] : [path.resolve(path.dirname(document), other)],
  );
  const allowed = [...new Set(files)].filter((file) => isInside(limit, file));
  if (!allowed.length) throw new Error(OUTSIDE);
  for (const file of allowed) if (await isFile(file)) return file;
  for (const file of allowed) {
    const similar = await similarFile(limit, file);
    if (similar) return similar;
  }
  return allowed[0];
}

/** Tells which images of a document were written, came or went. */
export async function watchImages(
  root: string,
  { document, sources }: { document: string; sources: string[] },
  onChange: (source: string) => void,
): Promise<() => void> {
  const watched = await Promise.all(
    sources.map(async (source) => {
      const file = await imageFile(root, document, source).catch(() => null);
      const listener = (now: Stats, before: Stats) => {
        if (now.mtimeMs !== before.mtimeMs || now.size !== before.size) onChange(source);
      };
      if (file) watchFile(file, { interval: WATCH_MS, persistent: false }, listener);
      return () => file && unwatchFile(file, listener);
    }),
  );
  return () => watched.forEach((stop) => stop());
}

/** Tells an image by its first bytes, because names can say anything. */
export function imageType(bytes: Uint8Array): string | null {
  const start = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 4096));
  const text = start.toString("latin1");
  if (text.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (text.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (/^GIF8[79]a/.test(text)) return "image/gif";
  if (/^RIFF[\s\S]{4}WEBP/.test(text)) return "image/webp";
  if (/^[\s\S]{4}ftypavi[fs]/.test(text)) return "image/avif";
  if (/^[\s\S]{4}ftyp(?:heic|heix|mif1)/.test(text)) return "image/heic";
  if (text.startsWith("BM")) return "image/bmp";
  if (text.startsWith("\0\0\x01\0")) return "image/x-icon";
  const svg = /^(?:\xef\xbb\xbf)?\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i;
  return svg.test(text) ? "image/svg+xml" : null;
}

const withType = (bytes: Buffer) => {
  const type = imageType(bytes);
  if (!type) throw new Error("This is not an image");
  return { type, data: bytes.toString("base64") };
};

export async function readImage(
  root: string,
  { document, source, isAllowed }: { document: string; source: string; isAllowed: boolean },
) {
  if (/^(?:https?:)?\/\//i.test(source)) {
    if (!isAllowed) throw new Error("The image is on the internet");
    // Old documents say http, and nearly all servers have both.
    return withType(await download(new URL(source.replace(/^http:/i, "https:"), "https://localhost")));
  }
  if (/^(?!file:)[a-z][a-z\d+.-]+:/i.test(source)) {
    throw new Error("Only images from https addresses and files can be shown");
  }
  const file = await imageFile(root, document, source);
  const handle = await open(file, "r").catch(() => {
    throw new Error("The file does not exist");
  });
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) throw new Error("This is not an image");
    if (stats.size > MAX_IMAGE) throw new Error("The image is larger than 20 MB");
    return withType(await handle.readFile());
  } finally {
    await handle.close();
  }
}

/** Addresses inside of the host's network, which a document must not reach. */
const internal = new BlockList();
const INTERNAL_IPV4 = [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
  "192.0.0.0/24", "192.168.0.0/16", "198.18.0.0/15", "224.0.0.0/3",
];
const INTERNAL_IPV6 = ["::/127", "64:ff9b::/96", "2002::/16", "fc00::/7", "fe80::/10", "ff00::/8"];
for (const [family, networks] of [["ipv4", INTERNAL_IPV4], ["ipv6", INTERNAL_IPV6]] as const) {
  for (const network of networks) {
    const [address, prefix] = network.split("/");
    internal.addSubnet(address, Number(prefix), family);
  }
}

export function isPublic(address: string): boolean {
  const family = isIP(address);
  // An IPv4 address that is written as an IPv6 one.
  if (!family || /^::ffff:/i.test(address)) return false;
  return !internal.check(address, family === 4 ? "ipv4" : "ipv6");
}

async function download(url: URL): Promise<Buffer> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    return await load(url, stop.signal, 3);
  } catch (error) {
    throw stop.signal.aborted ? new Error("The server takes too long to answer") : error;
  } finally {
    clearTimeout(timer);
  }
}

async function load(url: URL, signal: AbortSignal, redirects: number): Promise<Buffer> {
  if (url.protocol !== "https:") throw new Error("Only https addresses can be shown");
  const [found] = await lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true });
  if (!found || !isPublic(found.address)) throw new Error("The address is not on the internet");
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const request = get(
      url,
      {
        headers: { accept: "image/*" },
        signal,
        // The very address that was checked. A second lookup could give another one.
        lookup: (_, options, done) => {
          if (options.all) done(null, [found]);
          else done(null, found.address, found.family);
        },
      },
      resolve,
    );
    request.on("error", reject);
  });
  const { statusCode = 0, headers } = response;
  if (statusCode >= 300 && statusCode < 400 && headers.location) {
    response.destroy();
    if (redirects === 0) throw new Error("The address leads to too many others");
    return load(new URL(headers.location, url), signal, redirects - 1);
  }
  if (statusCode !== 200) {
    response.destroy();
    throw new Error(`The server answered ${statusCode}`);
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_IMAGE) throw new Error("The image is larger than 20 MB");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/bmp": "bmp",
  "image/x-icon": "ico",
  "image/svg+xml": "svg",
};

function checkDocument(document: string): void {
  const extension = path.extname(document).slice(1).toLowerCase();
  if (!path.isAbsolute(document) || ![...MARKDOWN_EXTENSIONS, ...TEXT_EXTENSIONS].includes(extension)) {
    throw new Error("This is not a text document");
  }
}

export async function addImage(input: { document: string; name: string; data: string }) {
  const { document, name, data } = input;
  checkDocument(document);
  if (!(await stat(document)).isFile()) throw new Error("The document does not exist");
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_IMAGE) throw new Error("The image is larger than 20 MB");
  const type = imageType(bytes);
  if (!type) throw new Error("This is not an image");
  const parent = path.dirname(document);
  let folder = IMAGE_FOLDERS[0];
  for (const candidate of [...IMAGE_FOLDERS].reverse()) {
    const stats = await stat(path.join(parent, candidate)).catch(() => null);
    if (stats?.isDirectory()) folder = candidate;
  }
  await mkdir(path.join(parent, folder), { recursive: true });
  const base =
    path
      .basename(name, path.extname(name))
      .normalize("NFC")
      .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "image";
  for (let number = 1; ; number += 1) {
    const fileName = `${base}${number > 1 ? `-${number}` : ""}.${EXTENSIONS[type]}`;
    try {
      // Never over another file.
      await writeFile(path.join(parent, folder, fileName), bytes, { flag: "wx" });
      return { source: encodeURI(`${folder}/${fileName}`) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || number >= 1000) throw error;
    }
  }
}

export async function restoreDocument(input: { document: string; data: string }) {
  checkDocument(input.document);
  const bytes = Buffer.from(input.data, "base64");
  if (bytes.length > MAX_TEXT) throw new Error("The text is larger than 1 MB");
  // Somebody else could have created it again.
  await writeFile(input.document, bytes, { flag: "wx" });
  return { isDone: true as const };
}

/** Links often leave out the extension, or lead to a folder with a README. */
/** As Paseo names it, so that a file that is open already does not get a second tab. */
const asTab = (root: string, file: string) => (isInside(root, file) ? path.relative(root, file) : file);

export async function findFile(root: string, input: { document: string; address: string }) {
  const file = resolveIn(root, input.document, input.address);
  const stats = await stat(file).catch(() => null);
  if (stats?.isFile()) return { path: asTab(root, file) };
  const others = stats?.isDirectory()
    ? ["README.md", "readme.md", "index.md"].map((name) => path.join(file, name))
    : MARKDOWN_EXTENSIONS.map((extension) => `${file}.${extension}`);
  for (const other of others) {
    const isThere = await access(other).then(
      () => true,
      () => false,
    );
    if (isThere) return { path: asTab(root, other) };
  }
  return { path: null };
}
