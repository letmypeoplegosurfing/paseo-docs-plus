import { type Change, compareText, type Line } from "./compare";
import { compareSheets, type Rows, type SheetChange } from "./compare-sheets";

export interface Comparison<Item> {
  changes: Item[];
  /**
   * The first change that the last version brought. The others are from the ones before it. It is -1
   * if the last version brought none.
   */
  newest: number;
  /** Comparing would take longer than looking. */
  isTooLarge?: boolean;
}

interface Kind<Version, Item> {
  sizeOf(version: Version): number;
  /** About 2,000 pages, which take up to three seconds. */
  limit: number;
  compare(before: Version, after: Version): Item[];
  /** Where a change starts and ends, as numbers that grow through the document. */
  spanOf(change: Item, version: Version): [start: number, end: number];
}

/** Programs save a file several times while they work. After a pause, a new series of changes begins. */
export const PAUSE = 60_000;

/** Compares each version with the one before the series of changes that it belongs to. */
export function createHistory<Version, Item>({ sizeOf, limit, compare, spanOf }: Kind<Version, Item>) {
  let base: Version | undefined;
  let latest: Version | undefined;
  let changedAt = -Infinity;
  return (version: Version, now: number): Comparison<Item> => {
    if (sizeOf(version) > limit) {
      base = latest = undefined;
      return { changes: [], newest: -1, isTooLarge: true };
    }
    if (base === undefined || latest === undefined) {
      base = latest = version;
      return { changes: [], newest: -1 };
    }
    const news = compare(latest, version);
    if (news.length) {
      if (now - changedAt > PAUSE) base = latest;
      changedAt = now;
    }
    const changes = base === latest ? news : compare(base, version);
    latest = version;
    if (!news.length || !changes.length) return { changes, newest: -1 };
    const [at] = spanOf(news[0], version);
    const spans = changes.map((change) => spanOf(change, version));
    const distanceOf = ([start, end]: [number, number]) => Math.max(start - at, at - Math.max(start, end - 1), 0);
    const least = Math.min(...spans.map(distanceOf));
    return { changes, newest: spans.findIndex((span) => distanceOf(span) === least) };
  };
}

const KINDS = {
  text: {
    sizeOf: (pages) => pages.reduce((sum, lines) => lines.reduce((own, { text }) => own + text.length, sum), 0),
    limit: 2_500_000,
    compare: compareText,
    spanOf: ({ places: [{ page, at, text }] }) => [page * 1e7 + at, page * 1e7 + at + text.length],
  } satisfies Kind<Line[][], Change>,
  sheets: {
    sizeOf: (sheets) => [...sheets.values()].reduce((sum, rows) =>
      [...rows.values()].reduce((own, cells) => own + cells.size, sum), 0),
    limit: 400_000,
    compare: compareSheets,
    spanOf: ({ sheet, row, rows }, sheets) => {
      const start = [...sheets.keys()].indexOf(sheet) * 1e8 + row;
      return [start, start + rows];
    },
  } satisfies Kind<Map<string, Rows>, SheetChange>,
};
type Kinds = { text: [Line[][], Change]; sheets: [Map<string, Rows>, SheetChange] };

const historyOf = <Name extends keyof Kinds>(name: Name) =>
  createHistory(KINDS[name] as unknown as Kind<Kinds[Name][0], Kinds[Name][1]>);

/**
 * Compares the versions of a document in a worker, which keeps the page usable. `code` is this
 * script itself.
 */
export function createComparer<Name extends keyof Kinds>(name: Name, code: string) {
  type Answer = Comparison<Kinds[Name][1]>;
  const answers = new Map<number, (answer: Answer) => void>();
  let count = 0;
  let worker: Worker | undefined;
  return (version: Kinds[Name][0]): Promise<Answer> => {
    worker ??= startWorker(name, code, (id, answer) => {
      answers.get(id)?.(answer as Answer);
      answers.delete(id);
    });
    count += 1;
    worker.postMessage({ id: count, version, now: Date.now() });
    return new Promise((resolve) => answers.set(count, resolve));
  };
}

function startWorker(name: keyof Kinds, code: string, onAnswer: (id: number, answer: unknown) => void): Worker {
  const url = URL.createObjectURL(new Blob([code, `\n;viewer.serve(${JSON.stringify(name)});`], { type: "text/javascript" }));
  const worker = new Worker(url);
  worker.onmessage = ({ data: { id, answer } }) => onAnswer(id, answer);
  worker.onerror = (event) => console.error("[docs-plus]", event.message);
  return worker;
}

/** Runs in the worker. */
export function serve(name: keyof Kinds): void {
  const compare = historyOf(name) as (version: unknown, now: number) => unknown;
  addEventListener("message", ({ data: { id, version, now } }) => {
    let answer: unknown = { changes: [], newest: -1 };
    try {
      answer = compare(version, now);
    } catch (error) {
      console.error("[docs-plus]", error);
    }
    (self as unknown as { postMessage(message: unknown): void }).postMessage({ id, answer });
  });
}
