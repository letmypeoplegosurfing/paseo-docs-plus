/** The same numbers on every run. */
export function randomFrom(seed: number): (limit: number) => number {
  let value = seed;
  return (limit) => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return Math.floor((value / 2147483648) * limit);
  };
}

/** What a program could do to a file: change, remove, add, move or repeat some lines. */
export function changeLines(text: string, random: (limit: number) => number): string {
  const lines = text.split("\n");
  for (let count = 1 + random(3); count > 0; count -= 1) {
    const at = random(lines.length);
    const kind = random(6);
    if (kind === 0) lines[at] += " 추가";
    if (kind === 1) lines.splice(at, 1 + random(3));
    if (kind === 2) lines.splice(at, 0, "", "새 문단입니다.", "");
    if (kind === 3) lines.splice(at, 0, "- new item");
    if (kind === 4) lines.splice(random(lines.length + 1), 0, ...lines.splice(at, 2));
    if (kind === 5) lines.splice(at, 0, ...lines.slice(at, at + 3));
  }
  return lines.join("\n");
}
