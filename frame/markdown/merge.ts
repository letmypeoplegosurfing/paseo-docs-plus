import { diff3Merge } from "node-diff3";

/** Words, runs of spaces, and single other letters. */
const tokensOf = (text: string) => text.match(/[\p{L}\p{N}]+|[ \t]+|[\s\S]/gu) ?? [];

/** Lines, each with its break. */
export const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/**
 * Applies the change from `before` to `after` to the way the author wrote the same text.
 * Null if the change touches a place that is written in another way.
 */
export function transplant(
  source: string,
  before: string,
  after: string,
  split: (text: string) => string[] = tokensOf,
): string | null {
  if (source === before) return after;
  if (after === before) return source;
  const [a, b, c] = [split(after), split(before), split(source)];
  const shortest = Math.min(a.length, b.length, c.length);
  let start = 0;
  while (start < shortest && a[start] === b[start] && b[start] === c[start]) start += 1;
  let end = 0;
  const last = (parts: string[]) => parts[parts.length - 1 - end];
  while (end < shortest - start && last(a) === last(b) && last(b) === last(c)) end += 1;
  const inside = (parts: string[]) => parts.slice(start, parts.length - end);
  let result = c.slice(0, start).join("");
  for (const part of diff3Merge(inside(a), inside(b), inside(c))) {
    const own = part.ok ?? (part.conflict && besideEachOther(part.conflict));
    if (!own) return null;
    result += own.join("");
  }
  return result + c.slice(c.length - end).join("");
}

/**
 * Two changes right next to each other, such as a line break that counts as a space here and the word
 * after it. They do not contradict each other. Null if they do.
 */
function besideEachOther({ a, o, b }: { a: string[]; o: string[]; b: string[] }): string[] | null {
  if (b.length !== o.length) return null;
  const least = Math.min(a.length, o.length);
  let start = 0;
  while (start < least && a[start] === o[start]) start += 1;
  let end = 0;
  while (end < least - start && a[a.length - 1 - end] === o[o.length - 1 - end]) end += 1;
  for (let at = start; at < o.length - end; at += 1) if (b[at] !== o[at]) return null;
  return [...b.slice(0, start), ...a.slice(start, a.length - end), ...b.slice(b.length - end)];
}

export interface Conflict {
  mine: string[];
  theirs: string[];
}

export interface Merged {
  /** Lines both sides agree on, and the places where they do not. */
  parts: (string[] | Conflict)[];
  conflicts: number;
}

/** Combines two versions of a file that both started from `base`. */
export function mergeLines(mine: string, base: string, theirs: string): Merged {
  const parts = diff3Merge(mine.split("\n"), base.split("\n"), theirs.split("\n"), {
    excludeFalseConflicts: true,
  }).map((part) => part.ok ?? { mine: part.conflict?.a ?? [], theirs: part.conflict?.b ?? [] });
  return { parts, conflicts: parts.filter((part) => !Array.isArray(part)).length };
}

export type Choice = "mine" | "theirs" | "both";

export function resolve({ parts }: Merged, choice: Choice): string {
  return parts
    .flatMap((part) => {
      if (Array.isArray(part)) return part;
      if (choice === "both") return [...part.mine, "", ...part.theirs];
      return part[choice];
    })
    .join("\n");
}
