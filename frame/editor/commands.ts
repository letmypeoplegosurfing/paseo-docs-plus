import type { Node } from "prosemirror-model";
import {
  type Command,
  type EditorState,
  Selection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { schema } from "../markdown/schema";
import {
  asTitle,
  type Block,
  blockAt,
  blocksIn,
  convert,
  isCell,
  isContainer,
  isInside,
  isMisplaced,
  type Kind,
  kindOf,
  lastOf,
  parentOf,
  type Path,
  pathAt,
  positionOf,
  replaceDoc,
  updateBlocks,
} from "./blocks";
import { BlockSelection, cursorIn, targetOf } from "./block-selection";

const { nodes } = schema;

/** Keeps the text cursor at its place in blocks that moved, or the blocks selected. */
function selectAgain(state: EditorState, tr: Transaction, parent: Path, from: number, to: number) {
  const { selection } = state;
  if (selection instanceof BlockSelection || from !== to || !selection.empty) {
    return tr.setSelection(BlockSelection.create(tr.doc, parent, from, to));
  }
  const target = targetOf(state);
  if (!target) return tr;
  const old = positionOf(state.doc, [...target.parent, target.from]);
  const position = positionOf(tr.doc, [...parent, from]) + selection.head - old;
  const $position = tr.doc.resolve(Math.min(position, tr.doc.content.size));
  return tr.setSelection(Selection.near($position));
}

export function turnInto(kind: Kind, attrs?: Record<string, unknown>): Command {
  return (state, dispatch) => {
    const target = targetOf(state, true);
    if (!target) return false;
    const { parent, from, to } = target;
    const { selection } = state;
    let count = 0;
    const next = updateBlocks(state.doc, parent, (blocks) => {
      const changed = blocks.slice(from, to + 1).flatMap((block) => convert(block, kind, attrs));
      count = changed.length;
      return [...blocks.slice(0, from), ...changed, ...blocks.slice(to + 1)];
    });
    if (!dispatch) return true;
    const tr = replaceDoc(state.tr, next);
    if (selection instanceof BlockSelection) {
      tr.setSelection(BlockSelection.create(tr.doc, parent, from, from + count - 1));
    } else if (from === to) {
      const path = [...parent, from];
      cursorIn(tr, path, selection.$from.parentOffset);
      if (!selection.empty && selection.$from.sameParent(selection.$to)) {
        const start = tr.selection.from;
        const size = tr.selection.$from.end() - start;
        const end = start + Math.min(size, selection.to - selection.from);
        if (tr.selection instanceof TextSelection) {
          tr.setSelection(TextSelection.create(tr.doc, start, end));
        }
      }
    } else {
      tr.setSelection(BlockSelection.create(tr.doc, parent, from, from + count - 1));
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** The same key again turns the block back into text. */
export function toggleKind(kind: Kind): Command {
  return (state, dispatch) => {
    const target = targetOf(state, true);
    if (!target) return false;
    const blocks = blocksIn(blockAt(state.doc, target.parent).node);
    const isOn = blocks.slice(target.from, target.to + 1).every((block) => kindOf(block) === kind);
    return turnInto(isOn ? "text" : kind)(state, dispatch);
  };
}

export const deleteBlocks: Command = (state, dispatch) => {
  const target = targetOf(state);
  if (!target) return false;
  const { parent, from, to } = target;
  const next = updateBlocks(state.doc, parent, (blocks) => [
    ...blocks.slice(0, from),
    ...blocks.slice(to + 1),
  ]);
  if (!dispatch) return true;
  const tr = replaceDoc(state.tr, next);
  const { node } = blockAt(tr.doc, parent);
  const count = blocksIn(node).length;
  if (count) {
    const index = Math.max(0, from - 1);
    const block = blocksIn(node)[index];
    const size = block.node.isTextblock ? block.node.content.size : Infinity;
    cursorIn(tr, [...parent, index], from > 0 ? size : 0);
  } else {
    cursorIn(tr, parent);
  }
  dispatch(tr.scrollIntoView());
  return true;
};

export const duplicateBlocks: Command = (state, dispatch) => {
  const target = targetOf(state);
  if (!target) return false;
  const { parent, from, to } = target;
  const next = updateBlocks(state.doc, parent, (blocks) => [
    ...blocks.slice(0, to + 1),
    ...blocks.slice(from, to + 1),
    ...blocks.slice(to + 1),
  ]);
  if (!dispatch || isMisplaced(next, state.doc)) return true;
  const tr = replaceDoc(state.tr, next);
  dispatch(selectAgain(state, tr, parent, to + 1, to + 1 + to - from).scrollIntoView());
  return true;
};

/** Moves blocks past their neighbour, or out of the block around them at its edge. */
export function moveBlocks(direction: -1 | 1): Command {
  return (state, dispatch) => {
    const target = targetOf(state);
    if (!target) return false;
    const { parent, from, to } = target;
    const count = blocksIn(blockAt(state.doc, parent).node).length;
    const isAtEdge = direction < 0 ? from === 0 : to === count - 1;
    if (isAtEdge) {
      if (!parent.length || isCell(blockAt(state.doc, parent).node)) return true;
      const place = [...parentOf(parent), lastOf(parent) + (direction > 0 ? 1 : 0)];
      return moveTo({ parent, from, to }, place)(state, dispatch);
    }
    const next = updateBlocks(state.doc, parent, (blocks) => {
      const result = [...blocks];
      const moved = result.splice(from, to - from + 1);
      result.splice(from + direction, 0, ...moved);
      return result;
    });
    if (dispatch && !isMisplaced(next, state.doc)) {
      const tr = replaceDoc(state.tr, next);
      dispatch(
        selectAgain(state, tr, parent, from + direction, to + direction).scrollIntoView(),
      );
    }
    return true;
  };
}

/** Moves or copies blocks so that they start at `place`, the path of the block that follows. */
export function moveTo(
  source: { parent: Path; from: number; to: number },
  place: Path,
  isCopy = false,
): Command {
  return (state, dispatch) => {
    const { parent, from, to } = source;
    for (let index = from; index <= to; index += 1) {
      if (!isCopy && isInside(parentOf(place), [...parent, index])) return false;
    }
    const container = parentOf(place);
    let moved: Block[] = [];
    // Marks the old place, so that the paths stay valid until the blocks are in the new one.
    const holes = new Set<Node>();
    let next = updateBlocks(state.doc, parent, (blocks) => {
      moved = blocks.slice(from, to + 1);
      if (isCopy) return blocks;
      return blocks.map((block, index) => {
        if (index < from || index > to) return block;
        const node = block.list ? hole(nodes.list_item) : hole(nodes.paragraph);
        holes.add(node);
        return { node, list: block.list };
      });
    });
    next = updateBlocks(next, container, (blocks) => {
      const result = [...blocks];
      result.splice(lastOf(place), 0, ...moved);
      return result;
    });
    next = without(next, holes);
    if (!dispatch || isMisplaced(next, state.doc)) return true;
    const tr = replaceDoc(state.tr, next);
    const path = pathOf(tr.doc, moved[0].node, isCopy ? place : undefined);
    if (path) {
      tr.setSelection(
        BlockSelection.create(tr.doc, parentOf(path), lastOf(path), lastOf(path) + moved.length - 1),
      );
    }
    dispatch(tr);
    return true;
  };
}

const hole = (type: typeof nodes.paragraph) =>
  type.create(null, type === nodes.list_item ? nodes.paragraph.create() : null);

/** Removes blocks wherever they are. */
function without(node: Node, holes: Set<Node>): Node {
  if (!holes.size || !isContainer(node)) return node;
  let isChanged = false;
  let next = node;
  const paths: [number, Node][] = [];
  blocksIn(node).forEach(({ node: child }, index) => {
    if (holes.has(child)) {
      isChanged = true;
      return;
    }
    const inner = without(child, holes);
    if (inner !== child) paths.push([index, inner]);
  });
  if (paths.length) {
    const changed = new Map(paths);
    next = updateBlocks(next, [], (blocks) =>
      blocks.map((block, index) => ({ ...block, node: changed.get(index) ?? block.node })),
    );
  }
  if (!isChanged) return next;
  return updateBlocks(next, [], (blocks) => blocks.filter(({ node: child }) => !holes.has(child)));
}

/** Where a node is now. `hint` wins if the same node is there more than once. */
function pathOf(doc: Node, node: Node, hint?: Path): Path | null {
  if (hint && blocksIn(blockAt(doc, parentOf(hint)).node)[lastOf(hint)]?.node.eq(node)) return hint;
  const search = (parent: Node, path: Path): Path | null => {
    for (const [index, block] of blocksIn(parent).entries()) {
      if (block.node === node || block.node.eq(node)) return [...path, index];
      const inner = search(block.node, [...path, index]);
      if (inner) return inner;
    }
    return null;
  };
  return search(doc, []);
}

/** Puts blocks into the block before them. Only some blocks can hold others in Markdown. */
export const indent: Command = (state, dispatch) => {
  const target = targetOf(state);
  if (!target) return false;
  const { parent, from, to } = target;
  if (from === 0) return false;
  const siblings = blocksIn(blockAt(state.doc, parent).node);
  const before = siblings[from - 1].node;
  if (![nodes.list_item, nodes.toggle].includes(before.type as typeof nodes.list_item)) return false;
  if (before.type === nodes.toggle && siblings[from].list) return false;
  const moved = siblings.slice(from, to + 1);
  const count = blocksIn(before).length;
  let next = updateBlocks(state.doc, parent, (blocks) => [
    ...blocks.slice(0, from),
    ...blocks.slice(to + 1),
  ]);
  next = updateBlocks(next, [...parent, from - 1], (blocks) => [...blocks, ...moved]);
  if (dispatch) {
    const tr = replaceDoc(state.tr, next);
    const inner = [...parent, from - 1];
    dispatch(selectAgain(state, tr, inner, count, count + to - from).scrollIntoView());
  }
  return true;
};

/** Moves blocks out of the one around them. What follows them there becomes their own content. */
export const outdent: Command = (state, dispatch) => {
  const target = targetOf(state);
  if (!target?.parent.length) return false;
  const { parent, from, to } = target;
  const outer = blockAt(state.doc, parent);
  if (isCell(outer.node)) return false;
  const siblings = blocksIn(outer.node);
  const moved = siblings.slice(from, to + 1);
  const rest = siblings.slice(to + 1);
  const last = moved[moved.length - 1];
  const takesRest = last.node.type === nodes.list_item && outer.node.type === nodes.list_item;
  const index = lastOf(parent);
  const next = updateBlocks(state.doc, parentOf(parent), (blocks) => {
    const kept = updateBlocks(outer.node, [], (inner) => [
      ...inner.slice(0, from),
      ...(takesRest ? [] : inner.slice(to + 1)),
    ]);
    const followers = takesRest && rest.length;
    const lastNode = followers
      ? updateBlocks(last.node, [], (inner) => [...inner, ...rest])
      : last.node;
    return [
      ...blocks.slice(0, index),
      { node: kept, list: outer.list },
      ...moved.slice(0, -1),
      { node: lastNode, list: last.list },
      ...blocks.slice(index + 1),
    ];
  });
  if (dispatch) {
    const tr = replaceDoc(state.tr, next);
    const start = index + 1;
    dispatch(selectAgain(state, tr, parentOf(parent), start, start + to - from).scrollIntoView());
  }
  return true;
};

export function insertBlocks(place: Path, blocks: readonly Block[]): Command {
  return (state, dispatch) => {
    const next = updateBlocks(state.doc, parentOf(place), (siblings) => {
      const result = [...siblings];
      result.splice(lastOf(place), 0, ...blocks);
      return result;
    });
    if (dispatch && !isMisplaced(next, state.doc)) dispatch(cursorIn(replaceDoc(state.tr, next), place).scrollIntoView());
    return true;
  };
}

export const emptyText = (): Block => ({ node: nodes.paragraph.create(), list: null });

/** An empty block of the same kind as its neighbour, for lists, and text otherwise. */
export function emptyLike({ node, list }: Block): Block {
  if (!list) return emptyText();
  const checked = node.attrs.checked === null ? null : false;
  return { node: nodes.list_item.create({ checked }, nodes.paragraph.create()), list };
}

export const selectCurrentBlock: Command = (state, dispatch) => {
  const target = targetOf(state);
  if (!target) return false;
  const { parent, from, to } = target;
  dispatch?.(state.tr.setSelection(BlockSelection.create(state.doc, parent, from, to)));
  return true;
};

/** First the text of the block, then the block, then all blocks. */
export const selectMore: Command = (state, dispatch) => {
  const { selection, doc, tr } = state;
  const { $from, $to } = selection;
  if (!(selection instanceof BlockSelection) && $from.parent.isTextblock && $from.sameParent($to)) {
    const isWhole = $from.parentOffset === 0 && $to.parentOffset === $from.parent.content.size;
    if (!isWhole) {
      dispatch?.(tr.setSelection(TextSelection.create(doc, $from.start(), $from.end())));
      return true;
    }
  }
  dispatch?.(tr.setSelection(BlockSelection.create(doc, [], 0, blocksIn(doc).length - 1)));
  return true;
};

/** Turns a special block back into text at its start, as the first step of deleting it. */
export const backspace: Command = (state, dispatch) => {
  const { selection, doc } = state;
  const { $from, empty } = selection;
  if (!empty || $from.parentOffset > 0 || !$from.parent.isTextblock) return false;
  const inner = pathAt(doc, $from.pos);
  const isFirst = inner && lastOf(inner) === 0 && isCell(blockAt(doc, parentOf(inner)).node);
  // Nothing goes over the edge of a cell.
  if (isFirst && $from.parent.type === nodes.paragraph) return kindOf(blockAt(doc, inner)) === "text" || turnInto("text")(state, dispatch);
  const path = pathAt(doc, $from.pos, true);
  if (!path) return false;
  const block = blockAt(doc, path);
  const kind = kindOf(block);
  if (kind !== "text") return turnInto("text")(state, dispatch);
  if (path.length > 1 && lastOf(path) === blocksIn(blockAt(doc, parentOf(path)).node).length - 1) {
    const outer = blockAt(doc, parentOf(path)).node;
    if (outer.type === nodes.list_item) return outdent(state, dispatch);
  }
  const index = lastOf(path) - 1;
  const before = blocksIn(blockAt(doc, parentOf(path)).node)[index]?.node;
  // Backspace after something without text selects it first.
  if (before?.isAtom || before?.type === nodes.table) {
    if (dispatch) {
      const tr = $from.parent.content.size
        ? state.tr
        : replaceDoc(state.tr, updateBlocks(doc, parentOf(path), (blocks) => blocks.filter((_, i) => i !== index + 1)));
      dispatch(tr.setSelection(BlockSelection.create(tr.doc, parentOf(path), index)));
    }
    return true;
  }
  return joinText(state, dispatch);
};

/** Delete at the end of a cell must not reach into the next one. */
export const stayInCell: Command = ({ selection: { $from, empty } }) => {
  const depth = $from.depth - 1;
  if (!empty || depth < 0 || !isCell($from.node(depth))) return false;
  return $from.parentOffset === $from.parent.content.size && $from.index(depth) === $from.node(depth).childCount - 1;
};

/** Adds the text to the end of the last text before it, however deep that is in lists. */
const joinText: Command = (state, dispatch) => {
  const { $from } = state.selection;
  const before = Selection.findFrom(state.doc.resolve($from.before()), -1, true);
  if (!before) return false;
  const target = before.$to.parent;
  const { parent } = $from;
  if (dispatch) {
    const path = pathAt(state.doc, $from.pos);
    if (!path) return false;
    const { tr } = state;
    const end = before.$to.pos;
    replaceDoc(tr, updateBlocks(state.doc, parentOf(path), (blocks) => blocks.filter((_, index) => index !== lastOf(path))));
    if (target.type === nodes.code_block) tr.insertText(parent.textContent, end);
    else tr.insert(end, target.type === nodes.toggle_title ? asTitle(parent.content) : parent.content);
    tr.setSelection(TextSelection.create(tr.doc, end));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const enter: Command = (state, dispatch) => {
  const { selection, doc } = state;
  const { $from, empty } = selection;
  const { parent } = $from;
  if (!parent.isTextblock) return false;
  if (parent.type === nodes.toggle_title) return enterTitle(state, dispatch);
  if (parent.type !== nodes.paragraph) return false;
  const path = pathAt(doc, $from.pos);
  if (!path) return false;
  const block = blockAt(doc, path);
  const isEmpty = empty && parent.content.size === 0;
  if (block.node.type === nodes.list_item && $from.index(-1) === 0) {
    if (isEmpty) {
      const outer = path.length > 1 ? blockAt(doc, parentOf(path)).node : null;
      if (outer?.type === nodes.list_item) return outdent(state, dispatch);
      return turnInto("text")(state, dispatch);
    }
    return splitItem(state, dispatch);
  }
  // An empty line at the end leaves the block around it.
  const outer = path.length > 1 ? blockAt(doc, parentOf(path)) : null;
  if (isEmpty && outer && lastOf(path) > 0) {
    const isLast = lastOf(path) === blocksIn(outer.node).length - 1;
    if (isLast && outer.node.type !== nodes.list_item && !isCell(outer.node)) return outdent(state, dispatch);
  }
  return false;
};

const splitItem: Command = (state, dispatch) => {
  const { tr } = state;
  if (!state.selection.empty) tr.deleteSelection();
  const { $from } = tr.selection;
  const path = pathAt(tr.doc, $from.pos);
  if (!path) return false;
  const { node, list } = blockAt(tr.doc, path);
  const own = $from.parent;
  const { parentOffset } = $from;
  const children = blocksIn(node);
  const isAtEnd = parentOffset === own.content.size;
  const checked = node.attrs.checked === null ? null : false;
  const text = nodes.paragraph.create(null, own.content.cut(parentOffset));
  const next = updateBlocks(tr.doc, parentOf(path), (blocks) => {
    const index = lastOf(path);
    const make = (first: Node, inside: Block[], attrs: Record<string, unknown>) => ({
      node: updateBlocks(nodes.list_item.create(attrs, first), [], () => inside),
      list,
    });
    const head = own.copy(own.content.cut(0, parentOffset));
    // At the start, the new item goes above, and the old one stays what it was.
    const pair =
      parentOffset === 0
        ? [make(nodes.paragraph.create(), [], { checked }), blocks[index]]
        : isAtEnd && children.length
          ? [make(head, [{ ...make(text, [], { checked }), list: children[0].list ?? list }, ...children], node.attrs)]
          : [make(head, [], node.attrs), make(text, children, { checked })];
    return [...blocks.slice(0, index), ...pair, ...blocks.slice(index + 1)];
  });
  if (dispatch) {
    replaceDoc(tr, next);
    const isInner = isAtEnd && children.length > 0;
    cursorIn(tr, isInner ? [...path, 0] : [...parentOf(path), lastOf(path) + 1]);
    dispatch(tr.scrollIntoView());
  }
  return true;
};

/** Enter in the title goes on with the content if that is visible, and with a new toggle if not. */
const enterTitle: Command = (state, dispatch) => {
  const { $from } = state.selection;
  const path = pathAt(state.doc, $from.pos);
  if (!path) return false;
  const { node } = blockAt(state.doc, path);
  if (!$from.parent.content.size) return turnInto("text")(state, dispatch);
  const { tr } = state;
  tr.deleteSelection();
  const { $from: $at } = tr.selection;
  const rest = $at.parent.content.cut($at.parentOffset);
  tr.delete($at.pos, $at.end());
  if (node.attrs.open) {
    const first = blocksIn(node)[0].node;
    const isEmpty = first.type === nodes.paragraph && first.content.size === 0;
    if (!isEmpty || rest.size) {
      const line = { node: nodes.paragraph.create(null, rest), list: null };
      replaceDoc(tr, updateBlocks(tr.doc, path, (blocks) => [line, ...(isEmpty ? blocks.slice(1) : blocks)]));
    }
    cursorIn(tr, [...path, 0]);
  } else {
    const toggle = nodes.toggle.create(null, [
      nodes.toggle_title.create(null, rest),
      nodes.paragraph.create(),
    ]);
    const place = [...parentOf(path), lastOf(path) + 1];
    replaceDoc(tr, updateBlocks(tr.doc, parentOf(path), (blocks) => {
      const result = [...blocks];
      result.splice(lastOf(place), 0, { node: toggle, list: null });
      return result;
    }));
    cursorIn(tr, place);
  }
  dispatch?.(tr.scrollIntoView());
  return true;
};

/** Checks a to-do, or opens and closes a toggle. */
export const activate: Command = (state, dispatch) => {
  const target = targetOf(state);
  if (!target) return false;
  const { parent, from, to } = target;
  const blocks = blocksIn(blockAt(state.doc, parent).node).slice(from, to + 1);
  const { tr } = state;
  let isDone = false;
  const isChecked = blocks.every(({ node }) => node.attrs.checked === true);
  blocks.forEach(({ node }, index) => {
    const position = positionOf(state.doc, [...parent, from + index]);
    if (typeof node.attrs.checked === "boolean") {
      tr.setNodeAttribute(position, "checked", !isChecked);
      isDone = true;
    } else if (node.type === nodes.toggle) {
      tr.setNodeAttribute(position, "open", !node.attrs.open).setMeta("addToHistory", false);
      isDone = true;
    }
  });
  if (isDone) dispatch?.(tr);
  return isDone;
};

export const toggleAll: Command = (state, dispatch) => {
  const { tr } = state;
  const found: [number, boolean][] = [];
  state.doc.descendants((node, position) => {
    if (node.type === nodes.toggle) found.push([position, node.attrs.open as boolean]);
    return !node.isTextblock;
  });
  if (!found.length) return false;
  const isOpen = found.some(([, open]) => open);
  for (const [position] of found) tr.setNodeAttribute(position, "open", !isOpen);
  dispatch?.(tr.setMeta("addToHistory", false));
  return true;
};
