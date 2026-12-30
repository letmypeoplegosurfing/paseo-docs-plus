import type { Mark, Node } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import { squash, wordsOf } from "../../viewer/compare";
import type { Look, Piece, TextLine } from "../changes";
import { languageOf } from "../editor/highlight";
import { wordsOf as withoutTags } from "./entities";
import { schema } from "./schema";
import type { Serializer } from "./serialize";

/** What is around a block. */
interface Around {
  kind: string;
  /** What the file has in front of its first line, such as the marker of an item. */
  lead: string;
}

/**
 * All text of a document, line by line, with the places of its letters. All lines count as cells,
 * because a change in one says nothing about the next.
 */
export function linesOf(doc: Node, serializer: Serializer): TextLine[] {
  const lines: TextLine[] = [];
  const read = (node: Node, at: number, around: Around): void => {
    const { kind, lead } = around;
    const { attrs } = node;
    const inner = (own: string, first = "") =>
      node.forEach((child, offset, index) =>
        read(child, at + 1 + offset, { kind: `${kind}>${own}`, lead: index ? "" : lead + first }));
    switch (node.type.name) {
      case "paragraph":
      case "heading":
        lines.push(textLine(node, at, around, () => lead + serializer.sourceOf(node)));
        break;
      case "toggle_title":
        lines.push(textLine(node, at, around, () => lead + node.textContent));
        break;
      case "blockquote":
        inner("quote", "> ");
        break;
      case "callout":
        inner(`callout ${attrs.kind}`, `> [!${attrs.kind}]\n> `);
        break;
      case "toggle":
        inner("toggle");
        break;
      case "footnote":
        inner(`footnote ${attrs.label}`, `[^${attrs.label}]: `);
        break;
      case "list":
        node.forEach((item, offset, index) => {
          const own = `${kind}>${attrs.ordered ? "ol" : "ul"}`;
          const { checked, id } = item.attrs as { checked: boolean | null; id: string };
          const box = checked === null ? "" : checked ? "[x] " : "[ ] ";
          const head = serializer.origins.get(id)?.head.trim().replace(/\[[ xX]\]$/, "").trim();
          item.forEach((child, inside, place) => {
            // What is written on an item itself says nothing about the blocks below its text.
            const start = attrs.ordered && index === 0 ? ` ${attrs.start}` : "";
            read(child, at + 2 + offset + inside, {
              kind: place ? own : `${own}${start} ${checked}`,
              lead: place ? "" : `${lead}${head || (attrs.ordered ? "1." : "-")} ${box}`,
            });
          });
        });
        break;
      case "table":
        if (attrs.caption) {
          const caption = withoutTags(attrs.caption as string);
          lines.push({ ...wholeLine(caption, at, at + node.nodeSize, `${kind}>caption`), block: { from: at, to: at + node.nodeSize, isCaption: true } });
        }
        node.forEach((row, offset, index) =>
          row.forEach((cell, inside) => {
            const { colspan, rowspan, align } = cell.attrs;
            // The first row speaks for its columns.
            const own = `${cell.type.name} ${colspan} ${rowspan} ${index ? "" : align}`;
            cell.forEach((child, within) =>
              read(child, at + 3 + offset + inside + within, { kind: `${kind}>${own}`, lead: "" }));
          }));
        break;
      case "code_block": {
        const info = attrs.info as string;
        const text = node.textContent;
        if (languageOf(info) === "mermaid" && text.trim()) {
          lines.push(wholeLine(text, at, at + node.nodeSize, `${kind}>${info}`));
          break;
        }
        let start = at + 1;
        text.split("\n").forEach((line, index) => {
          const from = start;
          start += line.length + 1;
          lines.push({
            ...plainLine(line, from, `${kind}>code ${info}`),
            source: () => (index ? line : `${lead}\`\`\`${info}\n${line}`),
          });
        });
        break;
      }
      case "horizontal_rule":
        lines.push(wholeLine("---", at, at + node.nodeSize, kind));
        break;
      case "math_block":
        if ((attrs.value as string).trim()) lines.push(wholeLine(attrs.value as string, at, at + node.nodeSize, `${kind}>math`));
        break;
      default:
        if (node.isAtom) lines.push(wholeLine(attrs.value as string, at, at + node.nodeSize, `${kind}>${node.type.name}`));
        else inner(node.type.name);
    }
  };
  doc.forEach((node, offset) => read(node, offset, { kind: "", lead: "" }));
  return lines;
}

/** A line of code or of a plain text file. */
export function plainLine(text: string, from: number, kind = ""): TextLine {
  return { text, kind, isCell: true, pieces: [{ start: 0, from, to: from + text.length, text }], looks: () => looksOf([{ text, format: "" }]) };
}

/** Something that changes as a whole. */
function wholeLine(text: string, from: number, to: number, kind: string): TextLine {
  return {
    text,
    kind,
    isCell: true,
    words: [squash(text)],
    pieces: [{ start: 0, from, to, text, isWhole: true }],
    block: { from, to },
    looks: () => looksOf([{ text, format: "" }]),
  };
}

function textLine(node: Node, at: number, { kind }: Around, source: () => string): TextLine {
  const pieces: Piece[] = [];
  const parts: { text: string; format: string }[] = [];
  const words: string[] = [];
  let hasWhole = false;
  let letters = 0;
  let run = "";
  const endRun = () => {
    words.push(...wordsOf(run));
    run = "";
  };
  node.forEach((child, offset) => {
    const whole = child.isText ? undefined : writtenAs(child);
    // Moving the words of a paragraph to other lines is no change of its text.
    const text = child.text ?? whole ?? (child.type.name === "hard_break" ? "\n" : " ");
    const from = at + 1 + offset;
    pieces.push({ start: letters, from, to: from + child.nodeSize, text, ...(child.isText ? {} : { isWhole: true }) });
    parts.push({ text, format: child.marks.map(formatOf).sort().join() });
    letters += squash(text).length;
    if (whole === undefined) run += text;
    else {
      endRun();
      if (squash(whole)) words.push(squash(whole));
      hasWhole = true;
    }
  });
  endRun();
  if (!pieces.length) pieces.push({ start: 0, from: at + 1, to: at + 1, text: "" });
  const last = node.type.name === "heading" ? `h${node.attrs.level}` : node.type.name;
  return {
    text: parts.map(({ text }) => text).join(""),
    kind: `${kind}>${last}`,
    isCell: true,
    ...(hasWhole ? { words } : {}),
    pieces,
    content: node.content as TextLine["content"],
    looks: () => looksOf(parts),
    source,
  };
}

/** What stands for something inside text that is no text itself. */
function writtenAs({ type, attrs }: Node): string | undefined {
  if (type.name === "image") return `![${attrs.alt}](${attrs.src})`;
  if (type.name === "math_inline") return `$${attrs.value}$`;
  if (type.name === "footnote_reference") return `[^${attrs.label}]`;
  if (type.name === "html_inline") return attrs.value as string;
}

const formatOf = ({ type, attrs: { form: _form, auto: _auto, reference: _reference, ...attrs } }: Mark) =>
  type.name + JSON.stringify(attrs);

function looksOf(parts: { text: string; format: string }[]): Look[] {
  const looks: Look[] = [];
  let space = "";
  for (const { text, format } of parts) {
    for (let at = 0; at < text.length; at += 1) {
      if (/\s/.test(text[at])) space += text[at];
      else {
        looks.push({ space, format });
        space = "";
      }
    }
  }
  return looks;
}

/** A letter that no text has. It shows where a place is in the file. */
const PIN = "\uE0A1";
const countLines = (text: string) => text.split("\n").length;

/** The line of the file, counted from 1, where a part of the document starts or ends. */
export function lineInFile(
  { doc, tr }: EditorState,
  serializer: Serializer,
  text: string,
  { from, to }: { from: number; to: number },
  isEnd: boolean,
): number {
  let place = -1;
  let block = -1;
  doc.nodesBetween(from, to, (node, at) => {
    if (!isEnd && (place >= 0 || block >= 0)) return false;
    if (node.isTextblock) {
      block = -1;
      place = Math.min(Math.max(isEnd ? to : from, at + 1), at + 1 + node.content.size);
    } else if (node.isBlock && node.isAtom) {
      place = -1;
      block = at;
    }
    return !node.isTextblock;
  });
  if (place >= 0) {
    const pinned = serializer.serialize(tr.insertText(PIN, place).doc);
    return countLines(pinned.slice(0, Math.max(0, pinned.indexOf(PIN))));
  }
  if (block < 0) return 1;
  // A paragraph in front of the block. What follows it is as it was.
  const pinned = serializer.serialize(tr.insert(block, schema.node("paragraph", null, schema.text(PIN))).doc);
  const rest = pinned.slice(pinned.indexOf(PIN) + 1).replace(/^[>\s]*\n/, "");
  const start = countLines(text.slice(0, Math.max(0, text.length - rest.length)));
  return isEnd ? start + countLines(serializer.sourceOf(doc.nodeAt(block) as Node)) - 1 : start;
}
