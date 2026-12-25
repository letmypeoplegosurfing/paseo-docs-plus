/** Items `a0` to `a1` of one list were replaced by items `b0` to `b1` of the other. */
export interface Hunk {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}

/** The work grows with the square of this. Beyond it, only items that occur once are matched. */
const MAX_EDITS = 1000;

/** Finds what two lists have in common, in order, and returns the parts between that. */
export function align(a: readonly string[], b: readonly string[]): Hunk[] {
  const numbers = new Map<string, number>();
  const toNumbers = (items: readonly string[]) =>
    Int32Array.from(items, (item) => {
      const known = numbers.get(item) ?? numbers.size;
      numbers.set(item, known);
      return known;
    });
  const hunks: Hunk[] = [];
  alignRange(toNumbers(a), toNumbers(b), { a0: 0, a1: a.length, b0: 0, b1: b.length }, hunks);
  return hunks;
}

function alignRange(a: Int32Array, b: Int32Array, range: Hunk, hunks: Hunk[]): void {
  let { a0, a1, b0, b1 } = range;
  while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) {
    a0 += 1;
    b0 += 1;
  }
  while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) {
    a1 -= 1;
    b1 -= 1;
  }
  if (a0 === a1 && b0 === b1) return;
  const rest = { a0, a1, b0, b1 };
  if (a0 === a1 || b0 === b1) return void hunks.push(rest);
  const edit = shortestEdit(a, b, rest);
  const matches = edit ?? commonOnce(a, b, rest);
  // What is between two matches can still have more in common, unless the edit is the shortest.
  const isDone = edit !== null || !matches.length;
  let at = { a: a0, b: b0 };
  for (const match of [...matches, { a: a1, b: b1, length: 0 }]) {
    const between = { a0: at.a, a1: match.a, b0: at.b, b1: match.b };
    if (between.a0 < between.a1 || between.b0 < between.b1) {
      if (isDone) hunks.push(between);
      else alignRange(a, b, between, hunks);
    }
    at = { a: match.a + match.length, b: match.b + match.length };
  }
}

interface Match {
  a: number;
  b: number;
  length: number;
}

/** Myers' algorithm. Null if the lists differ too much. */
function shortestEdit(a: Int32Array, b: Int32Array, { a0, a1, b0, b1 }: Hunk): Match[] | null {
  const n = a1 - a0;
  const m = b1 - b0;
  const limit = Math.min(n + m, MAX_EDITS);
  const furthest = new Int32Array(2 * limit + 3);
  const middle = limit + 1;
  const steps: Int32Array[] = [];
  for (let edits = 0; edits <= limit; edits += 1) {
    steps.push(furthest.slice(middle - edits - 1, middle + edits + 2));
    for (let k = -edits; k <= edits; k += 2) {
      const isDown = k === -edits || (k !== edits && furthest[middle + k - 1] < furthest[middle + k + 1]);
      let x = isDown ? furthest[middle + k + 1] : furthest[middle + k - 1] + 1;
      while (x < n && x - k < m && a[a0 + x] === b[b0 + x - k]) x += 1;
      furthest[middle + k] = x;
      if (x < n || x - k < m) continue;
      return walkBack(steps, n, m).map(({ x: left, y, length }) => ({
        a: a0 + left,
        b: b0 + y,
        length,
      }));
    }
  }
  return null;
}

function walkBack(steps: Int32Array[], n: number, m: number) {
  const matches: { x: number; y: number; length: number }[] = [];
  let x = n;
  let y = m;
  for (let edits = steps.length - 1; edits >= 0; edits -= 1) {
    const furthest = (k: number) => steps[edits][k + edits + 1];
    const k = x - y;
    const isDown = k === -edits || (k !== edits && furthest(k - 1) < furthest(k + 1));
    const from = isDown ? k + 1 : k - 1;
    const startX = edits ? furthest(from) + (isDown ? 0 : 1) : 0;
    if (x > startX) matches.push({ x: startX, y: startX - k, length: x - startX });
    if (!edits) break;
    x = furthest(from);
    y = x - from;
  }
  return matches.reverse();
}

/** Items that occur once in both lists, as far as they are in the same order. */
function commonOnce(a: Int32Array, b: Int32Array, { a0, a1, b0, b1 }: Hunk): Match[] {
  const places = (list: Int32Array, from: number, to: number) => {
    const found = new Map<number, number>();
    for (let at = from; at < to; at += 1) found.set(list[at], found.has(list[at]) ? -1 : at);
    return found;
  };
  const inA = places(a, a0, a1);
  const pairs: { a: number; b: number }[] = [];
  for (const [item, at] of places(b, b0, b1)) {
    const other = inA.get(item) ?? -1;
    if (at >= 0 && other >= 0) pairs.push({ a: other, b: at });
  }
  pairs.sort((one, other) => one.b - other.b);
  // The longest rising row of places in `a`.
  const ends: number[] = [];
  const before = new Int32Array(pairs.length).fill(-1);
  pairs.forEach((pair, index) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const half = (low + high) >> 1;
      if (pairs[ends[half]].a < pair.a) low = half + 1;
      else high = half;
    }
    if (low) before[index] = ends[low - 1];
    ends[low] = index;
  });
  const row: Match[] = [];
  for (let index = ends.at(-1) ?? -1; index >= 0; index = before[index]) {
    row.push({ ...pairs[index], length: 1 });
  }
  return row.reverse();
}
