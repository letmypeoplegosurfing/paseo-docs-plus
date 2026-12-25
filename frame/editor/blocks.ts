import { Fragment, type Node, type NodeType, Slice } from "prosemirror-model";
import type { Transaction } from "prosemirror-state";
import { ReplaceStep } from "prosemirror-transform";
import { childrenOf, isSimple } from "../markdown/html";
import { schema } from "../markdown/schema";

/**
 * One block as the reader sees it. The items of a list are blocks of their own here, next to the
 * paragraphs around the list, and what is indented below an item belongs to the item.
 */
export interface Block {
  node: Node;
  /** The list of a `list_item`. */
  list: Node | null;
}

/** The way from the document to a block: an index among its siblings for each level. */
export type Path = readonly number[];

const { nodes } = schema;

/** The children of a node that are its own text, not blocks in it. */
function ownChildren(node: Node): number {
  if (node.type === nodes.toggle) return 1;
  return node.type === nodes.list_item && node.firstChild?.type === nodes.paragraph ? 1 : 0;
}

const CONTAINERS = new Set<NodeType>([
  nodes.doc,
  nodes.blockquote,
  nodes.callout,
  nodes.toggle,
  nodes.list_item,
  nodes.footnote,
  nodes.table,
  nodes.table_header,
  nodes.table_cell,
]);

export const isContainer = (node: Node) => CONTAINERS.has(node.type);
export const isCell = ({ type }: Node) => type === nodes.table_cell || type === nodes.table_header;

/**
 * The blocks in a node with their positions, counted from the start of its content. In a table,
 * these are its cells, which nothing but the blocks in them can be moved out of or into.
 */
export function blocksIn(node: Node): (Block & { offset: number })[] {
  const result: (Block & { offset: number })[] = [];
  if (!isContainer(node)) return result;
  const first = ownChildren(node);
  node.forEach((child, offset, index) => {
    if (index < first) return;
    if (child.type === nodes.table_row) {
      child.forEach((cell, inner) => {
        result.push({ node: cell, list: null, offset: offset + 1 + inner });
      });
    } else if (child.type === nodes.list) {
      child.forEach((item, inner) => {
        result.push({ node: item, list: child, offset: offset + 1 + inner });
      });
    } else {
      result.push({ node: child, list: null, offset });
    }
  });
  return result;
}

/** Puts blocks into a node instead of the ones it had. Items next to each other become a list. */
export function withBlocks(node: Node, blocks: readonly Block[]): Node {
  if (node.type === nodes.table) {
    let at = 0;
    const rows = childrenOf(node).map((row) => row.copy(Fragment.from(childrenOf(row).map(() => blocks[at++].node))));
    return node.copy(Fragment.from(rows));
  }
  const before = blocksIn(node);
  const wereNeighbours = (a: Block, b: Block) => {
    const index = before.findIndex((block) => block.node === a.node);
    return index >= 0 && before[index + 1]?.node === b.node;
  };
  const children: Node[] = [];
  for (let index = 0; index < ownChildren(node); index += 1) children.push(node.child(index));
  for (let index = 0; index < blocks.length; ) {
    const { node: child, list } = blocks[index];
    if (!list) {
      children.push(child);
      index += 1;
      continue;
    }
    const items = [child];
    index += 1;
    while (index < blocks.length) {
      const next = blocks[index];
      const isSame =
        next.list === list ||
        // Lists that were apart from each other before stay apart.
        (next.list?.attrs.ordered === list.attrs.ordered &&
          !wereNeighbours(blocks[index - 1], next));
      if (!isSame) break;
      items.push(next.node);
      index += 1;
    }
    const isKept = list.childCount === items.length && items.every((item, i) => item === list.child(i));
    children.push(isKept ? list : list.copy(Fragment.from(items)));
  }
  const isEmpty = children.length === (node.type === nodes.toggle ? 1 : 0);
  if (isEmpty) children.push(nodes.paragraph.create());
  return node.copy(Fragment.from(children));
}

export function blockAt(doc: Node, path: Path): Block {
  let block: Block = { node: doc, list: null };
  for (const index of path) block = blocksIn(block.node)[index];
  return block;
}

/** Replaces the blocks in the node at `path`. */
export function updateBlocks(
  doc: Node,
  path: Path,
  change: (blocks: Block[]) => readonly Block[],
): Node {
  const [index, ...rest] = path;
  const blocks: Block[] = blocksIn(doc);
  if (index === undefined) return withBlocks(doc, change(blocks));
  // Changes one block without looking at the lists around it.
  const { node, offset } = blocksIn(doc)[index];
  const next = updateBlocks(node, rest, change);
  return doc.replace(offset, offset + node.nodeSize, new Slice(Fragment.from(next), 0, 0));
}


/** The position right before a block. */
export function positionOf(doc: Node, path: Path): number {
  let start = 0;
  let node = doc;
  for (const [depth, index] of path.entries()) {
    const block = blocksIn(node)[index];
    start += block.offset + (depth > 0 ? 1 : 0);
    node = block.node;
  }
  return start;
}

/**
 * The block around a position. If `isWhole` is set, the first paragraph in a quote or a callout
 * stands for all of it, and the text of a cell for its table.
 */
export function pathAt(doc: Node, position: number, isWhole = false): Path | null {
  const path: number[] = [];
  let node = doc;
  let start = 0;
  for (;;) {
    const blocks = blocksIn(node);
    const index = blocks.findIndex(
      ({ node: child, offset }) =>
        position >= start + offset && position < start + offset + child.nodeSize,
    );
    if (index < 0) break;
    const isFirst = index === 0 && blocks[0].node.isTextblock;
    if (isWhole && isFirst && (node.type === nodes.blockquote || node.type === nodes.callout)) break;
    path.push(index);
    start += blocks[index].offset + 1;
    node = blocks[index].node;
    if (isWhole && isCell(node) && isSimple(node)) return parentOf(path);
  }
  return path.length ? path : null;
}

export const parentOf = (path: Path): Path => path.slice(0, -1);
export const lastOf = (path: Path): number => path[path.length - 1];
export const isInside = (path: Path, outer: Path) =>
  path.length >= outer.length && outer.every((index, depth) => path[depth] === index);

/** The table around a block, or the block itself outside of tables. */
export function outOfTable(doc: Node, path: Path): Path {
  const depth = path.findIndex((_, index) => blockAt(doc, path.slice(0, index)).node.type === nodes.table);
  return depth < 0 ? path : path.slice(0, depth);
}

/** Front matter is only that at the very start of a file, and footnotes do not work inside others. */
export function isMisplaced(next: Node, before: Node): boolean {
  return hasMisplaced(next) && !hasMisplaced(before);
}

function hasMisplaced(doc: Node): boolean {
  let result = false;
  doc.descendants((node, position) => {
    if (node.type === nodes.front_matter && position > 0) result = true;
    if (node.type === nodes.footnote) node.descendants((inner) => void (result ||= inner.type === nodes.footnote));
    return !result && (isContainer(node) || node.type === nodes.list);
  });
  return result;
}

/** Marks a change that undoing takes back on its own, apart from what was typed before and after. */
export const ALONE = "alone";

/** Turns the document of a transaction into `next`, touching only the part that differs. */
export function replaceDoc(tr: Transaction, next: Node): Transaction {
  const { doc } = tr;
  const start = doc.content.findDiffStart(next.content);
  if (start === null) return tr;
  tr.setMeta(ALONE, true);
  const ends = doc.content.findDiffEnd(next.content);
  if (!ends) return tr;
  let { a, b } = ends;
  // The same letters at both ends of a change can be counted twice.
  const overlap = start - Math.min(a, b);
  if (overlap > 0) {
    a += overlap;
    b += overlap;
  }
  const before = tr.steps.length;
  try {
    tr.replace(start, a, next.slice(start, b));
  } catch {
    // The slice does not fit. The whole content always does.
  }
  if (tr.doc.eq(next)) return tr;
  if (tr.steps.length > before) return tr.replaceWith(0, tr.doc.content.size, next.content);
  return tr.step(new ReplaceStep(0, doc.content.size, new Slice(next.content, 0, 0)));
}

export type Kind =
  | "text"
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"
  | "bullet"
  | "number"
  | "todo"
  | "toggle"
  | "quote"
  | "callout"
  | "code"
  | "math";

export function kindOf({ node, list }: Block): Kind | null {
  switch (node.type) {
    case nodes.paragraph:
      return "text";
    case nodes.heading:
      return `h${node.attrs.level}` as Kind;
    case nodes.list_item:
      if (node.attrs.checked !== null) return "todo";
      return list?.attrs.ordered ? "number" : "bullet";
    case nodes.toggle:
      return "toggle";
    case nodes.blockquote:
      return "quote";
    case nodes.callout:
      return "callout";
    case nodes.code_block:
      return "code";
    case nodes.math_block:
      return "math";
    default:
      return null;
  }
}

interface Parts {
  text: Fragment;
  children: Block[];
}

/** The text of a block itself and the blocks in it, or null for one without text. */
function partsOf(block: Block): Parts | null {
  const { node } = block;
  switch (node.type) {
    case nodes.paragraph:
    case nodes.heading:
      return { text: node.content, children: [] };
    case nodes.toggle:
      return { text: node.child(0).content, children: blocksIn(node) };
    case nodes.list_item:
      if (!ownChildren(node)) return { text: Fragment.empty, children: blocksIn(node) };
      return { text: node.child(0).content, children: blocksIn(node) };
    case nodes.blockquote:
    case nodes.callout: {
      const [first, ...rest] = blocksIn(node);
      if (!first?.node.isTextblock || first.node.type === nodes.code_block) {
        return { text: Fragment.empty, children: blocksIn(node) };
      }
      return { text: first.node.content, children: rest };
    }
    case nodes.code_block:
      return { text: linesToText(node.textContent), children: [] };
    case nodes.math_block:
      return { text: linesToText(node.attrs.value as string), children: [] };
    default:
      return null;
  }
}

function linesToText(text: string): Fragment {
  const parts = text.split("\n").flatMap((line, index) => [
    ...(index > 0 ? [nodes.hard_break.create()] : []),
    ...(line ? [schema.text(line)] : []),
  ]);
  return Fragment.from(parts);
}

/** Text without line breaks, for blocks that are one line in Markdown. */
function inOneLine(text: Fragment): Fragment {
  const parts: Node[] = [];
  text.forEach((node) => {
    const isBreak = node.type === nodes.hard_break || node.type === nodes.soft_break;
    parts.push(isBreak ? schema.text(" ", node.marks) : node);
  });
  return Fragment.from(parts);
}

/** The title of a toggle is HTML in the file, so not everything can be in it. */
export function asTitle(text: Fragment): Fragment {
  const parts: Node[] = [];
  inOneLine(text).forEach((node) => {
    if (node.isText || node.type === nodes.image) return parts.push(node);
    const { value, label } = node.attrs as Record<string, string | undefined>;
    const words = node.type === nodes.math_inline ? `$${value}$` : (value ?? `[^${label}]`);
    return words && parts.push(schema.text(words.replace(/\s+/g, " ")));
  });
  return Fragment.from(parts);
}

const plainText = (text: Fragment) =>
  text.textBetween(0, text.size, "\n", (node) => {
    if (node.type.name.endsWith("_break")) return "\n";
    const { alt, value } = node.attrs as Record<string, string | undefined>;
    return alt ?? value ?? "";
  });

const newList = (ordered: boolean) => nodes.list.create({ ordered }, nodes.list_item.create(null, nodes.paragraph.create()));

/** The blocks that a block becomes. Usually one, or more if the new kind cannot have children. */
export function convert(block: Block, kind: Kind, attrs: Record<string, unknown> = {}): Block[] {
  const parts = partsOf(block);
  if (!parts) return [block];
  const { text, children } = parts;
  // The origin stays known, so that the file changes as little as possible.
  const { id } = block.node.attrs;
  const paragraph = () => nodes.paragraph.create({ id: textId(block) }, text);
  const inside = (node: Node) => ({ node: children.length ? withBlocks(node, [...blocksIn(node), ...children]) : node, list: null });
  switch (kind) {
    case "text":
      return [{ node: paragraph(), list: null }, ...children];
    case "bullet":
    case "number":
    case "todo": {
      const isItem = block.node.type === nodes.list_item;
      const isOrdered = kind === "number";
      const checked = kind === "todo" ? ((block.node.attrs.checked as boolean | null) ?? false) : null;
      const item = nodes.list_item.create({ id: isItem ? id : null, checked, ...attrs }, paragraph());
      const list = block.list?.attrs.ordered === isOrdered ? block.list : newList(isOrdered);
      return [{ node: withBlocks(item, children), list }];
    }
    case "toggle": {
      const title = nodes.toggle_title.create(null, asTitle(text));
      const toggle = nodes.toggle.create({ open: true }, [title, nodes.paragraph.create()]);
      return [{ node: withBlocks(toggle, children), list: null }];
    }
    case "quote":
      return [inside(nodes.blockquote.create({ id }, paragraph()))];
    case "callout": {
      const own = block.node.type === nodes.callout ? block.node.attrs : {};
      return [inside(nodes.callout.create({ id, ...own, ...attrs }, paragraph()))];
    }
    case "code": {
      const content = plainText(text);
      const node = nodes.code_block.create({ id, ...attrs }, content ? schema.text(content) : null);
      return [{ node, list: null }, ...children];
    }
    case "math":
      return [{ node: nodes.math_block.create({ value: plainText(text) }), list: null }, ...children];
    default: {
      const level = Number(kind.slice(1));
      const isKnown = !isContainer(block.node);
      const node = nodes.heading.create({ id: isKnown ? id : textId(block), level }, inOneLine(text));
      return [{ node, list: null }, ...children];
    }
  }
}

/** The origin of the text in a block. */
function textId({ node }: Block): unknown {
  if (node.isTextblock) return node.attrs.id;
  return node.firstChild?.type === nodes.paragraph ? node.firstChild.attrs.id : null;
}
