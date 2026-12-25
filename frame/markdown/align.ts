import { diffIndices } from "node-diff3";
import { Fragment, type Node } from "prosemirror-model";
import type { Transaction } from "prosemirror-state";
import { isEmptyParagraph, isSame } from "./compare";
import { childrenOf } from "./html";
import type { Origins, ParsedDocument } from "./parse";
import { schema } from "./schema";
import { Serializer } from "./serialize";

/** Nodes to put in the place of others. */
interface Part {
  from: number;
  to: number;
  nodes: Node[];
}

export interface Update {
  tr: Transaction;
  origins: Origins;
}

/**
 * Brings a document to a new version of its file. Blocks that are the same there stay the very
 * same nodes, so the cursor and open toggles stay as they are.
 */
export function updateTo(tr: Transaction, serializer: Serializer, next: ParsedDocument): Update {
  const { doc } = tr;
  const old: { node: Node; from: number }[] = [];
  doc.forEach((node, from) => {
    // Empty lines are only here, not in the file.
    if (!isEmptyParagraph(node)) old.push({ node, from });
  });
  const added: Node[] = [];
  next.doc.forEach((node) => {
    if (!isEmptyParagraph(node)) added.push(node);
  });
  const before = old.map(({ node }) => serializer.sourceOf(node) + targetsOf(node));
  const after = added.map((node) => (next.origins.get(node.attrs.id as string)?.source ?? "") + targetsOf(node));
  const hunks = diffIndices(before, after);

  const same = new Map<string, Node>();
  let line = 0;
  let shift = 0;
  const matchUntil = (end: number) => {
    for (; line < end; line += 1) matchNodes(added[line + shift], old[line].node, same);
  };
  const parts: Part[] = [];
  const joined = new Map<string, Node>();
  for (const { buffer1, buffer2 } of hunks) {
    const [start, count] = buffer1;
    matchUntil(start);
    const last = old[start + count - 1];
    const at = count ? old[start].from : last ? last.from + last.node.nodeSize : 0;
    const nodes = added.slice(buffer2[0], buffer2[0] + buffer2[1]);
    const replaced = old.slice(start, start + count);
    if (nodes.length === count) {
      replaced.forEach(({ node, from }, index) => {
        const whole = { from, to: from + node.nodeSize, nodes: [nodes[index]] };
        parts.push(...(partsIn(node, from, nodes[index], same, joined) ?? [whole]));
      });
    } else parts.push({ from: at, to: count ? last.from + last.node.nodeSize : at, nodes });
    line = start + count;
    shift = buffer2[0] + buffer2[1] - line;
  }
  matchUntil(old.length);

  // Undoing can bring back blocks of the old version, so their sources stay, too.
  const origins: Origins = new Map(serializer.origins);
  const idOf = (id: string | null) => (id && (same.get(id)?.attrs.id as string | undefined)) ?? id;
  for (const [id, origin] of next.origins) {
    const node = joined.get(id) ?? same.get(id);
    origins.set(idOf(id) as string, {
      ...origin,
      node: node ?? origin.node,
      previous: idOf(origin.previous),
    });
  }

  for (const { from, to, nodes } of [...parts].reverse()) {
    if (from === 0 && to === doc.content.size && !nodes.length) tr.replaceWith(0, to, schema.node("paragraph"));
    else if (nodes.length) tr.replaceWith(from, to, Fragment.from(nodes));
    else tr.delete(from, to);
  }
  if (doc.attrs.tail !== next.doc.attrs.tail) tr.setDocAttribute("tail", next.doc.attrs.tail);
  return { tr, origins };
}

/** The same text means something else when the definitions of its links change. */
function targetsOf(block: Node): string {
  const found: unknown[] = [];
  block.descendants((node) => {
    if (node.type.name === "footnote_reference") found.push(node.attrs.label);
    if (node.attrs.reference) found.push(node.attrs.src);
    for (const { attrs } of node.marks) if (attrs.reference) found.push(attrs.href);
  });
  return found.length ? `\0${JSON.stringify(found)}` : "";
}

const hasParts = (node: Node) => node.type.name === "list" || node.type.name === "table";

/**
 * What changes in a list or a table that is still the same one. The other rows and items stay as
 * they are, with the cursor in them. Null if it has to be replaced as a whole.
 */
function partsIn(old: Node, from: number, next: Node, same: Map<string, Node>, joined: Map<string, Node>): Part[] | null {
  const [before, after] = [childrenOf(old), childrenOf(next)];
  const isKept = hasParts(old) && old.attrs.id && isSame(old.copy(), next.copy()) && old.attrs.form === next.attrs.form;
  if (!isKept) return null;
  const least = Math.min(before.length, after.length);
  const isEven = before.length === after.length;
  let start = 0;
  while (start < least && isSame(before[start], after[start])) start += 1;
  let end = 0;
  while (end < least - start && isSame(before[before.length - 1 - end], after[after.length - 1 - end])) end += 1;
  const children = [...after];
  const result: Part[] = [];
  const replace = (first: number, last: number, nodes: Node[]) => {
    const sizeOf = (count: number) => before.slice(0, count).reduce((sum, { nodeSize }) => sum + nodeSize, from + 1);
    result.push({ from: sizeOf(first), to: sizeOf(last), nodes });
  };
  const keep = (index: number, place: number) => {
    matchNodes(after[place], before[index], same);
    children[place] = before[index];
  };
  for (let index = 0; index < start; index += 1) keep(index, index);
  if (isEven) {
    for (let index = start; index < before.length - end; index += 1) {
      if (isSame(before[index], after[index])) keep(index, index);
      else replace(index, index + 1, [after[index]]);
    }
  } else replace(start, before.length - end, after.slice(start, after.length - end));
  for (let index = before.length - end; index < before.length; index += 1) keep(index, index + after.length - before.length);
  same.set(next.attrs.id as string, old);
  joined.set(next.attrs.id as string, old.copy(Fragment.from(children)));
  return result;
}

/** Finds the old node for each new one with an id, if both have the same shape. */
function matchNodes(next: Node, old: Node, same: Map<string, Node>): void {
  if (next.type !== old.type) return;
  if (next.attrs.id) same.set(next.attrs.id as string, old);
  if (next.isTextblock) return;
  const children: Node[] = [];
  old.forEach((child) => {
    if (!isEmptyParagraph(child) || next.childCount === old.childCount) children.push(child);
  });
  if (children.length !== next.childCount) return;
  children.forEach((child, index) => matchNodes(next.child(index), child, same));
}
