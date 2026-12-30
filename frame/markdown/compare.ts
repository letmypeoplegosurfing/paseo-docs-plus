import type { Mark, Node } from "prosemirror-model";

/** Attributes that say how something is written, not what it is. */
const FORM = new Set(["id", "form", "auto", "colwidth", "open", "fence", "start", "dollars", "reference", "tail"]);

/**
 * Whether two blocks mean the same. Markdown cannot store empty paragraphs, or spaces at the edges
 * of a paragraph, so these do not count.
 */
export function isSame(a: Node, b: Node): boolean {
  if (a === b) return true;
  if (a.type !== b.type || attributes(a) !== attributes(b)) return false;
  if (a.type.name === "code_block") return a.textContent === b.textContent;
  // Titles of toggles are HTML, which has no spaces next to each other.
  if (a.type.name === "toggle_title") return textOf(a, true) === textOf(b, true);
  if (a.isTextblock) return textOf(a) === textOf(b);
  const [left, right] = [childrenOf(a), childrenOf(b)];
  return left.length === right.length && left.every((child, index) => isSame(child, right[index]));
}

export const isEmptyParagraph = (node: Node) =>
  node.type.name === "paragraph" && /^[ \t\n]*$/.test(node.textContent) && !hasAtom(node);

function hasAtom(node: Node): boolean {
  let found = false;
  node.forEach((child) => {
    if (!child.isText && !isBreak(child)) found = true;
  });
  return found;
}

const isBreak = (node: Node) => node.type.name === "soft_break" || node.type.name === "hard_break";

/** Lists next to each other count as one, because an empty paragraph can stand between them. */
function childrenOf(node: Node): Node[] {
  const children: Node[] = [];
  node.forEach((child) => {
    if (isEmptyParagraph(child)) return;
    const last = children[children.length - 1];
    if (child.type.name === "list" && isSameList(last, child)) {
      children[children.length - 1] = last.copy(last.content.append(child.content));
    } else children.push(child);
  });
  return children;
}

export const isSameList = (a: Node | null | undefined, b: Node) =>
  a?.type === b.type && a.attrs.ordered === b.attrs.ordered;

function attributes(node: Node): string {
  if (node.type.name === "list" && node.attrs.ordered) return `ordered ${node.attrs.start}`;
  return valuesOf(node.attrs);
}

function valuesOf(attrs: Record<string, unknown>): string {
  return JSON.stringify(Object.entries(attrs).filter(([name]) => !FORM.has(name)));
}

/** Links that are nothing but their address, however they are written. */
function addressesIn(node: Node): Set<Node> {
  const result = new Set<Node>();
  let last: Mark | undefined;
  let text = "";
  let run: Node[] = [];
  const finish = () => {
    const isOwn = last && !last.attrs.title && [text, `mailto:${text}`, `http://${text}`].includes(last.attrs.href as string);
    if (last?.attrs.auto || isOwn) for (const child of run) result.add(child);
    text = "";
    run = [];
  };
  node.forEach((child) => {
    const link = child.marks.find(({ type }) => type.name === "link");
    if (!link || !last?.eq(link)) finish();
    last = link;
    run.push(child);
    text += child.isText ? child.text : "\n";
  });
  finish();
  return result;
}

const markText = (mark: Mark) => mark.type.name + valuesOf(mark.attrs);

/** The letters of a text block, each with its formats. */
function textOf(node: Node, isHtml = false): string {
  const letters: { text: string; marks: string[]; isSpace: boolean }[] = [];
  const addresses = isHtml ? new Set<Node>() : addressesIn(node);
  node.forEach((child) => {
    // Programs turn addresses into links on their own.
    const isCode = child.marks.some(({ type }) => type.name === "code");
    const marks = child.marks
      .filter((mark) => (isCode || mark.type.name !== "link" || !addresses.has(child)) && (child.isText || mark.type.name !== "code"))
      .map(markText)
      .sort();
    if (child.isText) {
      for (const text of child.text ?? "") letters.push({ text, marks, isSpace: /\s/.test(text) });
    } else if (isBreak(child)) {
      // Markdown makes a space of a line break without a mark of its own, so it counts as one.
      const text = child.type.name === "hard_break" ? "break" : "wrap";
      letters.push({ text, marks, isSpace: true });
    } else {
      letters.push({ text: child.type.name + valuesOf(child.attrs), marks, isSpace: false });
    }
  });
  // Other spaces, such as the wide one, stay even at the edges.
  const isEdge = (letter: { text: string }) => /^([ \t]|wrap|break)$/.test(letter.text);
  while (letters.length && isEdge(letters[0])) letters.shift();
  while (letters.length && isEdge(letters[letters.length - 1])) letters.pop();
  const result: string[] = [];
  letters.forEach((letter, index) => {
    let { marks } = letter;
    if (letter.isSpace) {
      // Spaces belong to a format only if the letters on both sides do.
      let before = index;
      let after = index;
      while (letters[before]?.isSpace) before -= 1;
      while (letters[after]?.isSpace) after += 1;
      const next = letters[after]?.marks ?? [];
      marks = (letters[before]?.marks ?? []).filter((mark) => next.includes(mark));
      if (isHtml && isEdge(letter)) {
        if (!isEdge(letters[index - 1])) result.push(` \u0000${marks.join()}`);
        return;
      }
      // Lines are trimmed around breaks.
      if (letter.text === " " || letter.text === "\t") {
        const isGap = (other?: { text: string }) => other?.text === " " || other?.text === "\t";
        let first = index;
        let last = index;
        while (isGap(letters[first])) first -= 1;
        while (isGap(letters[last])) last += 1;
        if ([letters[first], letters[last]].some((other) => other?.isSpace && other.text.length > 1)) return;
      }
    }
    result.push(`${letter.text === "wrap" ? " " : letter.text}\u0000${marks.join()}`);
  });
  return result.join("\u0001");
}
