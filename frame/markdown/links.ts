import { Mark, type Node } from "prosemirror-model";
import type { Transaction } from "prosemirror-state";
import { schema } from "./schema";

const ADDRESS = /^(?:https?:\/\/|www\.)[^\s<>]+$/i;

/** The address that a program would open for a text, or null if it is not one. */
export function addressOf(text: string): string | null {
  if (!ADDRESS.test(text)) return null;
  return /^www\./i.test(text) ? `http://${text}` : text;
}

/** The address at the end of a text, without the punctuation of the sentence around it. */
export function addressBefore(text: string): { text: string; href: string } | null {
  let found = /(?:^|[\s(*_~])((?:https?:\/\/|www\.)[^\s<>]+)$/i.exec(text)?.[1] ?? "";
  found = found.replace(/[?!.,:*_~'"]+$/, "");
  while (found.endsWith(")") && found.split(")").length > found.split("(").length) {
    found = found.slice(0, -1);
  }
  const href = addressOf(found);
  return href && /\./.test(found) ? { text: found, href } : null;
}

/**
 * Links that are written as nothing but their address follow their text. If the text is no longer
 * an address, they become links with a text of their own.
 */
export function followText(tr: Transaction, doc: Node = tr.doc): Transaction {
  const { link } = schema.marks;
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    let index = 0;
    let offset = 0;
    while (index < node.childCount) {
      const { marks } = node.child(index);
      const mark = link.isInSet(marks);
      let isPlain = true;
      const start = offset;
      let text = "";
      do {
        text += node.child(index).text ?? "\n";
        isPlain &&= Mark.sameSet(node.child(index).marks, marks);
        offset += node.child(index).nodeSize;
        index += 1;
      } while (mark && index < node.childCount && mark.isInSet(node.child(index).marks));
      if (!mark?.attrs.auto) continue;
      const { href } = mark.attrs;
      if (isPlain && [text, `mailto:${text}`, `http://${text}`].includes(href as string)) continue;
      // Nothing can be bold in the middle of an address.
      const address = isPlain ? addressOf(text) : null;
      const next = link.create(address ? { ...mark.attrs, href: address } : { ...mark.attrs, auto: null });
      const from = position + 1 + start;
      tr.removeMark(from, from + offset - start, mark).addMark(from, from + offset - start, next);
    }
    return false;
  });
  return tr;
}
