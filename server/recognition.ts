import { mkdir, readdir, readFile, rename, stat, unlink, utimes, writeFile } from "node:fs/promises";
import { availableParallelism, homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { Worker } from "node:worker_threads";
import { brotliDecompressSync } from "node:zlib";
import { spawnProcess } from "@getpaseo/plugin/server";
import type { RecognizedWord } from "../shared/recognition";
import { VISION_SCRIPT } from "./vision";

/** What one page needs. Both readers get it, see vision.ts and engines/recognition.ts. */
export interface ReaderJob {
  path: string;
  /** Changes when the file does. */
  version: string;
  page: number;
  dpi: number;
  /** The longest side of the picture in dots. */
  maxSide: number;
  /** The folder of earlier results. A page whose `key` is a file in there is not read again. */
  known: string;
}
export type ReaderReply =
  /** `key` names the picture of the page. Without words, its result is known. */
  { key: string; words?: RecognizedWord[]; failure?: undefined } | { failure: string };

interface Reader {
  isBusy: boolean;
  timer?: NodeJS.Timeout;
  read(job: ReaderJob): Promise<ReaderReply>;
  close(): void;
}

/** More dots take longer and do not help. Fewer make small print unreadable. */
const DPI = 200;
const MAX_SIDE = 4000;
/** A reader takes up to 400 MB. */
const MAX_READERS = availableParallelism() >= 4 ? 2 : 1;
const IDLE_MS = 30_000;
const MAX_CACHE_BYTES = 50 * 1024 * 1024;

const home = process.env.PASEO_HOME || path.join(homedir(), ".paseo");
const cache = path.join(home, "plugin-data", "paseo-docs-plus", "recognized-text");

const readers = new Set<Reader>();
const queue: (() => void)[] = [];

export async function recognizePage(input: { path: string; size: number; page: number }) {
  try {
    const { size, mtimeMs } = await stat(input.path);
    if (size !== input.size) throw new Error("The file changed");
    const { path: file, page } = input;
    const version = `${file} ${size} ${mtimeMs}`;
    const reply = await withReader((reader) =>
      reader.read({ path: file, version, page, dpi: DPI, maxSide: MAX_SIDE, known: cache }),
    );
    if (reply.failure !== undefined) throw new Error(reply.failure);
    return { words: reply.words ? await remember(reply.key, reply.words) : await recall(reply.key) };
  } catch (error) {
    return { failure: error instanceof Error ? error.message : String(error) };
  }
}

/** Runs a job as soon as a reader is free. */
async function withReader<Result>(run: (reader: Reader) => Promise<Result>): Promise<Result> {
  let reader = [...readers].find(({ isBusy }) => !isBusy);
  if (!reader && readers.size >= MAX_READERS) {
    await new Promise<void>((resolve) => queue.push(resolve));
    return withReader(run);
  }
  if (!reader) {
    reader = process.platform === "darwin" ? startVision() : startTesseract();
    readers.add(reader);
  }
  reader.isBusy = true;
  clearTimeout(reader.timer);
  try {
    return await run(reader);
  } finally {
    reader.isBusy = false;
    if (readers.has(reader)) reader.timer = setTimeout(reader.close, IDLE_MS).unref();
    queue.shift()?.();
  }
}

/** Turns a program that answers one job after the other into a reader. */
function readerOf(send: (job: ReaderJob) => void, stop: () => void) {
  let waiting: { resolve(reply: ReaderReply): void; reject(error: Error): void } | undefined;
  const reader: Reader = {
    isBusy: false,
    read: (job) =>
      new Promise((resolve, reject) => {
        waiting = { resolve, reject };
        send(job);
      }),
    close() {
      clearTimeout(reader.timer);
      readers.delete(reader);
      waiting?.reject(new Error("The text recognition was closed"));
      stop();
    },
  };
  return {
    reader,
    onReply(reply: ReaderReply) {
      waiting?.resolve(reply);
      waiting = undefined;
    },
    onEnd(error: Error) {
      readers.delete(reader);
      waiting?.reject(error);
      waiting = undefined;
    },
  };
}

function startVision(): Reader {
  const child = spawnProcess("/usr/bin/osascript", ["-l", "JavaScript", "-e", VISION_SCRIPT], {
    stdio: "pipe",
  });
  const { reader, onReply, onEnd } = readerOf(
    (job) => child.stdin.write(`${JSON.stringify(job)}\n`),
    () => child.kill(),
  );
  let complaint = "";
  child.stderr.on("data", (data) => (complaint = `${complaint}${data}`.slice(0, 500)));
  // Without a listener, a program that ended would take the plugin with it.
  child.stdin.on("error", onEnd);
  child.on("error", onEnd);
  child.on("close", () => onEnd(new Error(complaint.trim() || "The text recognition ended")));
  createInterface({ input: child.stdout }).on("line", (line) => onReply(JSON.parse(line)));
  return reader;
}

function startTesseract(): Reader {
  const started = import("./vendor/engines/recognition.json").then(({ default: packed }) => {
    const files = Object.fromEntries(
      Object.entries(packed).map(([name, text]) => [name, brotliDecompressSync(Buffer.from(text, "base64"))]),
    );
    const { "recognition.js": code, ...others } = files;
    const worker = new Worker(code.toString(), { eval: true, workerData: { files: others } });
    worker.unref();
    worker.on("message", onReply);
    worker.on("error", (error) => onEnd(error instanceof Error ? error : new Error(String(error))));
    worker.on("exit", () => onEnd(new Error("The text recognition ended")));
    return worker;
  });
  const { reader, onReply, onEnd } = readerOf(
    (job) => void started.then((worker) => worker.postMessage(job), onEnd),
    () => void started.then((worker) => worker.terminate(), () => {}),
  );
  return reader;
}

const fileOf = (key: string) => path.join(cache, `${key}.json`);

async function recall(key: string): Promise<RecognizedWord[]> {
  const words = JSON.parse(await readFile(fileOf(key), "utf8")) as RecognizedWord[];
  // The results used last stay longest.
  const now = new Date();
  await utimes(fileOf(key), now, now).catch(() => {});
  return words;
}

let isPruning = false;
/** Keeps a result. The next reading works without it, so a full disk is no failure. */
async function remember(key: string, words: RecognizedWord[]): Promise<RecognizedWord[]> {
  try {
    await mkdir(cache, { recursive: true, mode: 0o700 });
    const part = `${fileOf(key)}.${Math.random().toString(36).slice(2)}`;
    await writeFile(part, JSON.stringify(words), { mode: 0o600 });
    await rename(part, fileOf(key));
    if (!isPruning) {
      isPruning = true;
      setTimeout(() => void prune().catch(() => {}).finally(() => (isPruning = false)), 5000).unref();
    }
  } catch (error) {
    console.warn("Docs+ could not store recognized text", error);
  }
  return words;
}

async function prune(): Promise<void> {
  const names = await readdir(cache);
  const files = await Promise.all(
    names.map(async (name) => {
      const file = path.join(cache, name);
      const { size, mtimeMs } = await stat(file);
      return { file, size, mtimeMs };
    }),
  );
  files.sort((one, other) => other.mtimeMs - one.mtimeMs);
  let total = 0;
  for (const { file, size } of files) {
    total += size;
    if (total > MAX_CACHE_BYTES) await unlink(file);
  }
}

export function closeReaders(): void {
  [...readers].forEach((reader) => reader.close());
}
