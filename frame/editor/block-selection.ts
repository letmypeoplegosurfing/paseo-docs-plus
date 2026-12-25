import { Fragment, type Node, type ResolvedPos, Slice } from "prosemirror-model";
import {
  type EditorState,
  Selection,
  SelectionRange,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import type { Mappable } from "prosemirror-transform";
import { schema } from "../markdown/schema";
import {
  type Block,
  blockAt,
  blocksIn,
  isCell,
  lastOf,
  parentOf,
  type Path,
  pathAt,
  positionOf,
  replaceDoc,
  updateBlocks,
} from "./blocks";

const { nodes } = schema;

/** Whole blocks that are next to each other. `anchor` and `head` are indexes in their parent. */
export class BlockSelection extends Selection {
  private constructor(
    $from: ResolvedPos,
    $to: ResolvedPos,
    readonly parent: Path,
    readonly first: number,
    readonly last: number,
  ) {
    super($from, $to, [new SelectionRange($from.min($to), $from.max($to))]);
  }

  static create(doc: Node, parent: Path, first: number, last = first): BlockSelection {
    // Cells are selected by the plugin for tables.
    if (blockAt(doc, parent).node.type === nodes.table) return BlockSelection.create(doc, parentOf(parent), lastOf(parent));
    const start = positionOf(doc, [...parent, Math.min(first, last)]);
    const end = [...parent, Math.max(first, last)];
    const after = positionOf(doc, end) + blockAt(doc, end).node.nodeSize;
    const [from, to] = first <= last ? [start, after] : [after, start];
    return new BlockSelection(doc.resolve(from), doc.resolve(to), parent, first, last);
  }

  /** The blocks between two positions, or null if there are none. */
  static between(doc: Node, from: number, to: number, isReversed = false): BlockSelection | null {
    const path = pathAt(doc, from);
    if (!path) return null;
    const parent = parentOf(path);
    const first = lastOf(path);
    let last = first;
    const count = blocksIn(blockAt(doc, parent).node).length;
    while (last + 1 < count && positionOf(doc, [...parent, last + 1]) < to) last += 1;
    return isReversed
      ? BlockSelection.create(doc, parent, last, first)
      : BlockSelection.create(doc, parent, first, last);
  }

  get start(): number {
    return Math.min(this.first, this.last);
  }

  get end(): number {
    return Math.max(this.first, this.last);
  }

  get blocks(): Block[] {
    const { node } = blockAt(this.$from.doc, this.parent);
    return blocksIn(node).slice(this.start, this.end + 1);
  }

  map(doc: Node, mapping: Mappable): Selection {
    const from = mapping.map(this.from, 1);
    const to = mapping.map(this.to, -1);
    const next = from < to ? BlockSelection.between(doc, from, to, this.first > this.last) : null;
    return next ?? Selection.near(doc.resolve(Math.min(from, doc.content.size)));
  }

  eq(other: Selection): boolean {
    return (
      other instanceof BlockSelection && other.anchor === this.anchor && other.head === this.head
    );
  }

  content(): Slice {
    return new Slice(nodesOf(this.blocks), 0, 0);
  }

  /** Pasted blocks go below the selected ones, so nothing is lost. */
  replace(tr: Transaction, content = Slice.empty): void {
    const parent = blockAt(tr.doc, this.parent).node;
    const isKept = content.size > 0;
    const added = blocksIn(schema.node("doc", null, asBlocks(content.content)));
    const next = updateBlocks(tr.doc, this.parent, (blocks) => [
      ...blocks.slice(0, isKept ? this.end + 1 : this.start),
      ...(isKept ? added : []),
      ...blocks.slice(this.end + 1),
    ]);
    const count = blocksIn(parent).length;
    replaceDoc(tr, next);
    if (isKept) {
      const first = this.end + 1;
      tr.setSelection(BlockSelection.create(tr.doc, this.parent, first, first + added.length - 1));
    } else if (count > this.end - this.start + 1) {
      const index = Math.max(0, this.start - 1);
      cursorIn(tr, [...this.parent, index], this.start > 0 ? Infinity : 0);
    } else {
      cursorIn(tr, this.parent);
    }
  }

  replaceWith(tr: Transaction, node: Node): void {
    this.replace(tr, new Slice(Fragment.from(node), 0, 0));
  }

  getBookmark() {
    return new BlockBookmark(this.anchor, this.head);
  }

  toJSON() {
    return { type: "blocks", anchor: this.anchor, head: this.head };
  }

  static fromJSON(doc: Node, { anchor, head }: { anchor: number; head: number }): Selection {
    return new BlockBookmark(anchor, head).resolve(doc);
  }
}
BlockSelection.prototype.visible = false;
Selection.jsonID("blocks", BlockSelection);

class BlockBookmark {
  constructor(
    readonly anchor: number,
    readonly head: number,
  ) {}

  map(mapping: Mappable) {
    return new BlockBookmark(mapping.map(this.anchor), mapping.map(this.head));
  }

  resolve(doc: Node): Selection {
    const from = Math.min(this.anchor, this.head);
    const to = Math.max(this.anchor, this.head);
    return (
      BlockSelection.between(doc, from, to, this.anchor > this.head) ??
      Selection.near(doc.resolve(Math.min(from, doc.content.size)))
    );
  }
}

/** Text that is not in a block yet gets one. */
function asBlocks(content: Fragment): Fragment {
  if (!content.size) return Fragment.from(schema.nodes.paragraph.create());
  if (content.firstChild?.isInline) return Fragment.from(schema.nodes.paragraph.create(null, content));
  if (content.firstChild?.type === schema.nodes.list_item) {
    return Fragment.from(schema.nodes.list.create(null, content));
  }
  return content;
}

/** Blocks as they are in a document, with their lists around the items. */
export function nodesOf(blocks: readonly Block[]): Fragment {
  const nodes: Node[] = [];
  for (let index = 0; index < blocks.length; ) {
    const { node, list } = blocks[index];
    index += 1;
    if (!list) {
      nodes.push(node);
      continue;
    }
    const items = [node];
    while (blocks[index]?.list?.attrs.ordered === list.attrs.ordered) {
      items.push(blocks[index].node);
      index += 1;
    }
    nodes.push(schema.nodes.list.create({ ...list.attrs, id: null }, items));
  }
  return Fragment.from(nodes);
}

/**
 * The blocks that a command works on: the selected ones, or those that the text cursor is in. The
 * text of a cell counts only if `isInCells` is set. Otherwise it stands for its table.
 */
export function targetOf(state: EditorState, isInCells = false): { parent: Path; from: number; to: number } | null {
  const { selection, doc } = state;
  if (selection instanceof BlockSelection) {
    return { parent: selection.parent, from: selection.start, to: selection.end };
  }
  const find = (position: number) => {
    const inner = isInCells ? pathAt(doc, position) : null;
    const isText = inner && isCell(blockAt(doc, parentOf(inner)).node);
    return isText ? inner : pathAt(doc, position, true);
  };
  const start = find(selection.from);
  const end = find(selection.empty ? selection.from : selection.to - 1);
  if (!start || !end) return null;
  let depth = 0;
  while (depth < start.length - 1 && depth < end.length - 1 && start[depth] === end[depth]) depth += 1;
  const parent = start.slice(0, depth);
  if (blockAt(doc, parent).node.type === nodes.table) return { parent: parentOf(parent), from: lastOf(parent), to: lastOf(parent) };
  return { parent, from: start[depth], to: end[depth] };
}

/** Puts the cursor into the text of a block. */
export function cursorIn(tr: Transaction, path: Path, offset = 0): Transaction {
  // The document itself has no position before it.
  const position = path.length ? positionOf(tr.doc, path) : -1;
  const { node } = blockAt(tr.doc, path);
  let start = -1;
  if (node.isTextblock) start = position + 1;
  node.descendants((child, inner) => {
    if (start < 0 && child.isTextblock) start = position + inner + 2;
    return start < 0;
  });
  if (start < 0) return tr.setSelection(BlockSelection.create(tr.doc, parentOf(path), lastOf(path)));
  const size = tr.doc.resolve(start).parent.content.size;
  return tr.setSelection(TextSelection.create(tr.doc, start + Math.min(offset, size)));
}
