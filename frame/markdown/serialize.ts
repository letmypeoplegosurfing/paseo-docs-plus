import { Mark, type Node } from "prosemirror-model";
import { isEmptyParagraph, isSame, isSameList } from "./compare";
import { childrenOf, needsHtml, sectionsOf, writeBlocks, writeImage, writeInline } from "./html";
import { linesOf, transplant } from "./merge";
import { columnsOf, type Origin, type Origins, parseMarkdown } from "./parse";
import { schema } from "./schema";

/** Stands before each backslash that may turn out not to be needed. */
const ESCAPE = "\uE000";
const PUNCTUATION = /[\p{P}\p{S}]/u;
const MAX_CHECKED_ESCAPES = 60;
const ADDRESS = /((?:https?:\/\/|www\.)[^\s<]+)/i;

/**
 * Writes a document as Markdown. Blocks that did not change are copied from their source, so an
 * edit in one block leaves the bytes of all others alone. In a block that did change, the change
 * is applied to the way the author wrote it, as far as that works.
 */
export class Serializer {
  private leaves = new WeakMap<Node, string>();
  /** The same with the form of the origin. */
  private written = new WeakMap<Node, string>();
  /** What stands between the tags of cells in HTML. */
  private cells = new WeakMap<Node, string>();
  /** What texts may refer to: the targets of links, and the names of footnotes. */
  private definitions: string | null = null;
  private definitionCount = 0;
  /** Labels whose definition is not in the document any more. */
  private lost = new Set<string>();

  constructor(readonly origins: Origins) {}

  serialize(doc: Node): string {
    const tail = doc.attrs.tail as string;
    const definitions: string[] = [];
    const notes = new Set<string>();
    doc.descendants((node) => {
      if (node.type.name === "definition") definitions.push(node.attrs.value as string);
      if (node.type.name === "footnote") notes.add(`[^${node.attrs.label}]: -`);
      return !node.isTextblock;
    });
    const joined = [...definitions, ...notes].join("\n\n");
    if (joined !== this.definitions) {
      this.definitions = joined;
      this.definitionCount = joined ? parseMarkdown(joined).doc.childCount : 0;
      const left = new Set(definitions.map(labelOf));
      const all = [...this.origins.values()].flatMap(({ node }) =>
        node.type.name === "definition" ? [labelOf(node.attrs.value as string)] : [],
      );
      this.lost = new Set(all.filter((label) => !left.has(label)));
      this.leaves = new WeakMap();
      this.written = new WeakMap();
      this.cells = new WeakMap();
    }
    const content = this.children(doc, "\n\n");
    const wasEmpty = this.origins.size === 0;
    if (!content) return wasEmpty ? tail : "";
    return content + (wasEmpty ? "\n" : tail);
  }

  /** The source of one block of the document. */
  sourceOf(node: Node): string {
    return this.block(node);
  }

  /** Blocks one after the other, with the gaps they had. */
  private children(parent: Node, defaultGap: string, first = 0): string {
    let result = "";
    let previous: Node | null = null;
    let before = "";
    let wasEmpty = false;
    parent.forEach((node, _, index) => {
      if (index < first) return;
      if (isEmptyParagraph(node)) {
        wasEmpty = true;
        return;
      }
      const isNext = node.type.name === "list" && isSameList(previous, node);
      let gap = "";
      // Markdown has no empty line in a list. Until something is written there, it is one list.
      if (isNext && wasEmpty) gap = "\n";
      else if (previous) gap = this.gap(previous, node, parent, defaultGap);
      else if (parent.type.name === "doc") {
        const origin = this.origin(node);
        if (origin?.previous === null) gap = origin.gap;
      }
      const [margin] = /[ \t]*$/.exec(gap) ?? [""];
      let source = this.block(node, isNext && !wasEmpty ? markerOf(before) : undefined, margin);
      const isOwn = previous && this.origin(node)?.previous === previous.attrs.id && this.origin(previous);
      // Indented code cannot come first, and its tabs mean something else after other spaces.
      if (node.type.name === "code_block" && parent.type.name !== "doc" && (!previous || /^\t/m.test(source))) {
        if (/^(?: {4}|\t)/.test(source)) source = writeCode(node, undefined);
      }
      if (previous && !(isOwn && this.isUnchanged(previous) && this.isUnchanged(node))) {
        const isIndented = (code: string) => /^(?: {4}|\t)/.test(code);
        const goesOn = ["list", "footnote"].includes(previous.type.name) || isIndented(before);
        // Code without a fence would go on with the code or the list before it.
        if (node.type.name === "code_block" && isIndented(source) && goesOn) source = writeCode(node, undefined);
        const isTight = !/\n[ \t]*\n/.test(gap);
        const isTable = isHtmlTable(before) || isRewritten(this.origin(node), source);
        if (isTight && ((!isOwn && isOpen(previous)) || needsGap(previous, source) || isTable)) gap = `\n\n${margin}`;
      }
      result += gap + source;
      previous = node;
      before = source;
      wasEmpty = false;
    });
    return result;
  }

  private origin(node: Node): Origin | undefined {
    const origin = this.origins.get(node.attrs.id as string);
    return origin?.node.type === node.type ? origin : undefined;
  }

  private isUnchanged(node: Node): boolean {
    const origin = this.origin(node);
    return origin !== undefined && isSame(node, origin.node) && !this.hasLost(node);
  }

  private isLost(reference: unknown): boolean {
    if (!reference) return false;
    // Something that was copied out of a document has no definitions with it.
    return !this.origins.size || this.lost.has(asLabel((reference as { label: string }).label));
  }

  /** Whether the target of a link in the block was deleted. It has to be written with the link. */
  private hasLost(block: Node): boolean {
    if (!this.lost.size) return false;
    let result = false;
    block.descendants((node) => {
      result ||= this.isLost(node.attrs.reference) || node.marks.some(({ attrs }) => this.isLost(attrs.reference));
      return !result;
    });
    return result;
  }

  private gap(previous: Node, node: Node, parent: Node, defaultGap: string): string {
    const origin = this.origins.get(node.attrs.id as string);
    if (origin?.previous && origin.previous === previous.attrs.id) {
      const isTight = !/\n[ \t]*\n/.test(origin.gap);
      // Without an empty line between them, some blocks would become one if their types changed.
      if (!isTight || (this.origin(node) && this.origin(previous))) return origin.gap;
    }
    if (parent.type.name === "list_item" && node.type.name === "list" && !this.isLoose(parent)) {
      return "\n";
    }
    return defaultGap;
  }

  private isLoose(item: Node): boolean {
    return /\n[ \t]*\n/.test(this.origins.get(item.attrs.id as string)?.source ?? "");
  }

  /**
   * `marker` is the one of a list of the same kind right before this one, and `margin` the space
   * that was written before the block.
   */
  private block(node: Node, marker?: string, margin?: string): string {
    const origin = this.origin(node);
    const ownMargin = node.type.name === "list" && origin ? this.marginOf(origin.node.child(0)) : margin;
    const space = margin ?? ownMargin ?? "";
    if (origin && space === (ownMargin ?? "") && this.isUnchanged(node)) return origin.source;
    const write = (block: Node) =>
      block.type.name === "list" ? this.list(block, space, marker) : this.write(block, origin);
    const source = write(node);
    if (space !== (ownMargin ?? "")) return source;
    const { name } = node.type;
    // These keep their form on their own.
    if (!origin || node.isAtom || ["paragraph", "heading", "table"].includes(name)) return source;
    return this.keepForm(node, origin, source, write(origin.node));
  }

  /** Brings back what the author did in another way, such as lines of a quote without a mark. */
  private keepForm(node: Node, origin: Origin, source: string, before: string): string {
    if (before === origin.source) return source;
    const own = transplant(origin.source, before, source, linesOf);
    if (own === null || own === source) return source;
    const { doc } = parseMarkdown(this.withDefinitions(own));
    let block = doc.child(0);
    if (node.type.name === "list_item" && block.type.name === "list" && block.childCount === 1) {
      block = block.child(0);
    }
    return doc.childCount - this.definitionCount === 1 && isSame(block, node) ? own : source;
  }

  private write(node: Node, origin: Origin | undefined): string {
    const { attrs } = node;
    switch (node.type.name) {
      case "paragraph":
      case "heading": {
        let source = this.written.get(node);
        if (source === undefined) {
          source = this.leaf(node, origin);
          this.written.set(node, source);
        }
        return source;
      }
      case "horizontal_rule":
        return "---";
      case "code_block":
        return writeCode(node, origin);
      case "math_block":
        return attrs.fence ? fenced(attrs.value as string, attrs.fence as string) : `$$\n${attrs.value}\n$$`;
      case "front_matter":
        return `---\n${attrs.value}\n---`;
      case "html_block":
      case "definition":
        return attrs.value as string;
      case "blockquote":
        return this.quote(this.children(node, "\n\n"), origin);
      case "callout": {
        const known = /\[!(\w+)\]/.exec(origin?.head ?? "")?.[1].toUpperCase();
        const head = origin && known === attrs.kind ? origin.head : `[!${attrs.kind}]`;
        const content = this.children(node, "\n\n");
        // The head would be part of an underlined heading, and a line of dashes would make a table of it.
        const isUnderlined = node.child(0).type.name === "heading" && !/^ {0,3}#/.test(content);
        const isApart = isUnderlined || isOpen(node.child(0)) || needsGap(node, content) || /^[|:\- \t]+(?:\n|$)/.test(content);
        return this.quote(`${head}${isApart ? "\n\n" : "\n"}${content}`.replace(/\n+$/, ""), origin);
      }
      case "toggle": {
        const canonical = (toggle: Node) =>
          `<details>\n<summary>${writeInline(toggle.child(0))}</summary>`;
        const head =
          (origin && transplant(origin.head, canonical(origin.node), canonical(node))) ??
          canonical(node);
        const content = this.children(node, "\n\n", 1);
        return `${head}\n${content ? `\n${content}\n` : ""}\n</details>`;
      }
      case "footnote": {
        const isKnown = origin?.node.attrs.label === attrs.label;
        const head = isKnown && origin ? origin.head : `[^${attrs.label}]: `;
        return head + indent(this.children(node, "\n\n"), "    ");
      }
      case "table":
        return this.table(node, origin);
      default:
        throw new Error(`No Markdown for ${node.type.name}`);
    }
  }

  private quote(content: string, origin: Origin | undefined): string {
    const isNarrow = origin && !origin.source.split("\n").some((line) => /^ {0,3}> /.test(line));
    const mark = isNarrow && !/^[ \t]/m.test(content) ? ">" : "> ";
    return content
      .split("\n")
      .map((line) => (line ? mark + line : ">"))
      .join("\n");
  }

  private marginOf(item: Node): string {
    return this.origins.get(item.attrs.id as string)?.margin ?? "";
  }

  private list(node: Node, margin: string, other?: string): string {
    const origin = this.origin(node);
    const items: Node[] = [];
    node.forEach((item) => items.push(item));
    const known = items.map((item) => this.origins.get(item.attrs.id as string));
    const heads = known.flatMap((item) =>
      item?.node.type.name === "list_item" ? [item.head] : [],
    );
    const { ordered, start } = node.attrs as { ordered: boolean; start: number };
    const isOrdered = (head: string) => /^\d/.test(head);
    const usual = heads.find((head) => isOrdered(head) === ordered);
    let mark = ordered ? (/^\d+(.)/.exec(usual ?? "")?.[1] ?? ".") : (usual?.[0] ?? "-");
    // Lists with the same marker would become one.
    if (other === mark && !origin) {
      if (ordered) mark = mark === "." ? ")" : ".";
      else mark = mark === "-" ? "*" : "-";
    }
    const numbers = heads.filter(isOrdered).map(numberOf);
    // Some authors write 1. in front of every item.
    const isConstant = numbers.length > 1 && numbers.every((number) => number === numbers[0]);
    const isLoose = known.some((item) => item?.previous && /\n[ \t]*\n/.test(item.gap));
    let result = "";
    let number = start;
    items.forEach((item, index) => {
      const itemOrigin = this.origin(item);
      if (index > 0) {
        const before = this.origin(items[index - 1]);
        if (before && itemOrigin && itemOrigin.previous === before.node.attrs.id) {
          result += itemOrigin.gap.replace(/[ \t]*$/, margin);
          number += numberOf(itemOrigin.head) - numberOf(before.head);
        } else {
          result += (isLoose ? "\n\n" : "\n") + margin;
          number += isConstant ? 0 : 1;
        }
      }
      const own =
        itemOrigin && isOrdered(itemOrigin.head) === ordered ? itemOrigin.head : undefined;
      const bullet = ordered ? `${number}${mark}` : mark;
      const space = /^\S+([ \t]*)/.exec(own ?? usual ?? "")?.[1] || " ";
      const kept = /^\S+/.exec(own ?? "")?.[0] === bullet ? itemOrigin : undefined;
      if (kept && this.isUnchanged(item)) {
        result += withMargin(kept.source, kept.margin ?? "", margin);
        return;
      }
      const { checked } = item.attrs as { checked: boolean | null };
      let task = "";
      if (checked !== null) {
        const old = /\[([ xX])\][ \t]?$/.exec(own ?? "");
        task = old && (old[1] !== " ") === checked ? old[0] : `[${checked ? "x" : " "}] `;
      }
      const write = (block: Node, mark: string) => {
        const content = this.children(block, "\n\n");
        if (!content) return `${bullet} ${mark}`.trimEnd();
        const width = columnsOf(margin + bullet + space);
        // Blocks right after the box would be its text.
        if (mark && isEmptyParagraph(block.child(0))) {
          return `${bullet}${space}${mark.trimEnd()}\n${" ".repeat(width)}${indent(content, " ".repeat(width))}`;
        }
        const line = bullet + space + mark + indent(content, " ".repeat(width));
        const isRule = /^([-*])(?:[ \t]*\1){2,}[ \t]*(?:\n|$)/.test(line) && block.child(0).isTextblock;
        // This would be a box.
        const isBox = !mark && /^\[[ xX]\](?:\s|$)/.test(content) && block.child(0).type.name === "paragraph";
        return isRule || isBox ? `${bullet}${space}\\${indent(content, " ".repeat(width))}` : line;
      };
      const source = write(item, task);
      if (kept && (kept.margin ?? "") === margin) {
        const mark = /\[[ xX]\][ \t]?$/.exec(kept.head)?.[0] ?? "";
        result += this.keepForm(item, kept, source, write(kept.node, mark));
      } else {
        result += source;
      }
    });
    return result;
  }

  /**
   * A table is written with pipes as long as these can hold it. One that the author wrote as HTML
   * without a need stays HTML.
   */
  private table(node: Node, origin: Origin | undefined): string {
    const isHtml = isHtmlTable(origin?.source ?? "");
    if (needsHtml(node) || (origin && isHtml && !needsHtml(origin.node))) return this.htmlTable(node, isHtml ? origin : undefined);
    return this.pipeTable(node, isHtml ? undefined : origin);
  }

  private htmlTable(table: Node, origin: Origin | undefined): string {
    const { more, caption, cols } = table.attrs as { more: string; caption: string | null; cols: string[] | null };
    const rows = childrenOf(table);
    const sources = rows.map((row) => this.htmlRow(row));
    const isKept = ["more", "caption", "cols"].every((name) => JSON.stringify(origin?.node.attrs[name]) === JSON.stringify(table.attrs[name]));
    const own = origin && isKept && this.splice(origin, rows, sources);
    if (own && (hasShapeOf(table, origin.node) || this.isTable(own, table))) return own;
    const sections = sectionsOf(table);
    const lines = [`<table${more}>`];
    if (caption !== null) lines.push(`<caption>${caption}</caption>`);
    if (cols) lines.push("<colgroup>", ...cols.map((width) => (width.startsWith(" ") ? `<col${width}>` : width ? `<col width="${width}">` : "<col>")), "</colgroup>");
    sources.forEach((source, index) => {
      if (sections[index] !== sections[index - 1]) lines.push(...between(sections[index - 1], sections[index]));
      lines.push(source);
    });
    return [...lines, ...between(sections[sections.length - 1], ""), "</table>"].join("\n");
  }

  private htmlRow(row: Node): string {
    const origin = this.htmlOrigin(row);
    if (origin && this.isUnchanged(row)) return origin.source;
    const cells = childrenOf(row);
    const sources = cells.map((cell) => this.htmlCell(cell));
    const own = origin && origin.node.attrs.more === row.attrs.more && this.splice(origin, cells, sources);
    return own || [`<tr${row.attrs.more}>`, ...sources, "</tr>"].join("\n");
  }

  private htmlOrigin(node: Node): Origin | undefined {
    const origin = this.origin(node);
    return origin?.source.startsWith("<") ? origin : undefined;
  }

  private htmlCell(cell: Node): string {
    const origin = this.htmlOrigin(cell);
    if (origin && this.isUnchanged(cell)) return origin.source;
    let source = this.cells.get(cell);
    if (source === undefined) {
      source = this.writeCell(cell, origin);
      this.cells.set(cell, source);
    }
    const name = cell.type.name === "table_header" ? "th" : "td";
    const { colspan, rowspan, align, more } = cell.attrs as { colspan: number; rowspan: number; align: string | null; more: string };
    const attributes = [
      colspan > 1 ? ` colspan="${colspan}"` : "",
      rowspan > 1 ? ` rowspan="${rowspan}"` : "",
      align ? ` align="${align}"` : "",
      more,
    ].join("");
    const isKept = origin && cell.hasMarkup(cell.type, { ...origin.node.attrs, id: cell.attrs.id });
    const [end] = (isKept && END.exec(origin.source)) || [`</${name}>`];
    return `${isKept ? origin.head : `<${name}${attributes}>`}${source}${end}`;
  }

  private writeCell(cell: Node, origin: Origin | undefined): string {
    const inner = origin?.source.slice(origin.head.length).replace(END, "") ?? "";
    const forms = (node: Node): string[] => {
      const isRaw = node.childCount === 1 && node.child(0).type.name === "html_block";
      const html = isRaw ? (node.child(0).attrs.value as string).replace(/\n\s*\n/g, "\n") : writeBlocks(node);
      const content = this.children(node, "\n\n");
      const markdown = content ? `\n\n${content}\n\n` : "";
      if (html === null) return [markdown];
      return /\n[ \t]*\n/.test(inner) ? [markdown, html] : [html, markdown];
    };
    const all = forms(cell);
    const own = origin && transplant(inner, forms(origin.node)[0], all[0]);
    return [...(own ? [own] : []), ...all].find((source) => this.isCell(source, cell)) ?? all[all.length - 1];
  }

  private isCell(source: string, cell: Node): boolean {
    const table = parseMarkdown(this.withDefinitions(`<table>\n<tr>\n<td>${source}</td>\n</tr>\n</table>`)).doc.child(0);
    const row = table.type.name === "table" ? table.child(0) : null;
    return row?.childCount === 1 && isSameContent(row.child(0), cell);
  }

  private isTable(source: string, table: Node): boolean {
    return isSame(parseMarkdown(this.withDefinitions(source)).doc.child(0), table);
  }

  /**
   * Puts the rows of a table or the cells of a row into the source around them. The spaces between
   * them stay as they were. Null if there is no place for the tags between them.
   */
  private splice(origin: Origin, parts: Node[], sources: string[]): string | null {
    const old = childrenOf(origin.node).flatMap((part) => this.origins.get(part.attrs.id as string) ?? []);
    if (!old.length || !parts.length) return null;
    const start = origin.node.type.name === "table" ? 0 : origin.head.length;
    const length = old.reduce((sum, { gap, source }) => sum + gap.length + source.length, start);
    const tail = origin.source.slice(length);
    const sectionOf = (gap: string) => /<(t(?:head|body|foot))\b[^<]*$/i.exec(gap)?.[1].toLowerCase();
    const sections = new Map<unknown, string>();
    let section = "";
    for (const { node, gap } of old) {
      section = sectionOf(gap) ?? section;
      sections.set(node.attrs.id, section);
    }
    const usualIn = (own: string | undefined) => {
      const peers = old.filter(({ node }) => sections.get(node.attrs.id) === own);
      return peers.find(({ gap }, index) => index > 0 && !gap.includes("<"))?.gap ?? /\n[ \t]*$/.exec(peers[0]?.gap ?? "")?.[0] ?? "";
    };
    let result = origin.source.slice(0, start);
    let before = sections.get(old[0].node.attrs.id);
    for (const [index, part] of parts.entries()) {
      const at = old.findIndex(({ node }) => node.attrs.id === part.attrs.id);
      const isNext = at > 0 && old[at - 1].node.attrs.id === parts[index - 1]?.attrs.id;
      const own = sections.get(part.attrs.id) ?? before;
      let gap = index === 0 ? old[0].gap : isNext ? old[at].gap : usualIn(own);
      if (own !== before) {
        const edge = old.slice(1).find(({ gap: other }) => sectionOf(other) === own);
        if (!edge || index === 0) return null;
        gap = edge.gap;
      }
      result += gap + sources[index];
      before = own;
    }
    return before === section ? result + tail : null;
  }

  private pipeTable(node: Node, origin: Origin | undefined): string {
    const canonical = (row: Node) =>
      `| ${childrenOf(row)
        .map((cell) => this.leaf(cell))
        .join(" | ")} |`;
    const lines = childrenOf(node).map((row, index) => {
      const known = this.htmlOrigin(row) ? undefined : this.origin(row);
      const wasHeader = known?.previous === null;
      if (known && isSame(row, known.node) && wasHeader === (index === 0)) return known.source;
      const own = known && this.row(row, known);
      return own && this.isRow(own, row) ? own : canonical(row);
    });
    const delimiter = (table: Node) =>
      `| ${childrenOf(table.child(0))
        .map(({ attrs }) => DELIMITERS[attrs.align as string] ?? "---")
        .join(" | ")} |`;
    const isKept = origin && delimiter(origin.node) === delimiter(node);
    lines.splice(1, 0, isKept ? origin.head : delimiter(node));
    return lines.join("\n");
  }

  /** Keeps the spaces and pipes between the cells, and the cells that did not change. */
  private row(row: Node, origin: Origin): string | null {
    const parts = origin.source.split(/(?<!\\)\|/);
    const first = parts[0].trim() ? 0 : 1;
    const { childCount } = origin.node;
    if (row.childCount !== childCount || parts.length < first + childCount) return null;
    for (const [index, cell] of childrenOf(row).entries()) {
      const before = origin.node.child(index);
      if (isSameContent(cell, before)) continue;
      const [, start, body, end] = /^([ \t]*)([\s\S]*?)([ \t]*)$/.exec(parts[first + index]) ?? [];
      const own = transplant(body, this.leaf(before), this.leaf(cell));
      parts[first + index] =
        start + (own !== null && this.isLeaf(own, cell) ? own : this.leaf(cell)) + (end || start);
    }
    return parts.join("|");
  }

  private isRow(source: string, row: Node): boolean {
    const text = `${source}\n${"|-".repeat(row.childCount)}|`;
    const table = parseMarkdown(this.withDefinitions(text)).doc.child(0);
    if (table.type.name !== "table" || table.childCount !== 1) return false;
    const cells = childrenOf(table.child(0));
    return (
      cells.length === row.childCount &&
      cells.every((cell, index) => isSameContent(cell, row.child(index)))
    );
  }

  private withDefinitions(source: string): string {
    return this.definitions ? `${source}\n\n${this.definitions}` : source;
  }

  /** A paragraph, a heading or a table cell. */
  private leaf(node: Node, origin?: Origin): string {
    let canonical = this.leaves.get(node);
    if (canonical === undefined) {
      canonical = this.writeLeaf(node);
      this.leaves.set(node, canonical);
    }
    if (!origin) return canonical;
    const isHeading = node.type.name === "heading";
    const [head, body, foot] = isHeading
      ? splitHeading(origin.source)
      : splitSpaces(origin.source);
    const isKept = !isHeading || origin.node.attrs.level === node.attrs.level;
    const textOf = (source: string) => (isHeading ? source.replace(/^#+ ?/, "") : source);
    const text = textOf(canonical);
    const own = isKept ? transplant(body, textOf(this.leaf(origin.node)), text) : null;
    for (const content of [own, text]) {
      if (content !== null && isKept && this.isLeaf(head + content + foot, node)) {
        return head + content + foot;
      }
    }
    return canonical;
  }

  private writeLeaf(node: Node): string {
    const isHeading = node.type.name === "heading";
    const isCell = node.type.name.startsWith("table_");
    const write = (escape: boolean, withTags = false, withAddresses = true) => {
      const text = new InlineWriter({ escape, isCell, isHeading, withTags, withAddresses }, (reference) => this.isLost(reference))
        .write(isCell ? node.child(0) : node)
        .replace(/^[ \t\n]+|[ \t\n]+$/g, "");
      if (isHeading) {
        const line = text.replace(/[ \t]*\n[ \t]*/g, " ").replace(/(^|[ \t])(#+)$/, `$1${escape ? ESCAPE : ""}${escape ? "\\" : ""}$2`);
        return `${"#".repeat(node.attrs.level as number)} ${line}`.replace(/ +$/, "");
      }
      return isCell ? text.replace(/\\?\n/g, "<br>") : text;
    };
    const plain = write(false);
    if (this.isLeaf(plain, node)) return plain;
    const clean = (text: string) => text.replaceAll(ESCAPE, "");
    const withStarts = (text: string) => (isHeading || isCell ? text : escapeLineStarts(text));
    let escaped = withStarts(write(true));
    // Programs make links of addresses, and a backslash would be a part of the link.
    if (!this.isLeaf(clean(escaped), node)) escaped = withStarts(write(true, false, false));
    if (!this.isLeaf(clean(escaped), node)) {
      // The symbols do not work in some places. HTML works everywhere.
      const withTags = clean(withStarts(write(true, true)));
      return this.isLeaf(withTags, node) ? withTags : clean(escaped);
    }
    // Keep only the backslashes that change something.
    let at = escaped.length;
    for (let count = 0; count < MAX_CHECKED_ESCAPES && at > 0; count += 1) {
      at = escaped.lastIndexOf(ESCAPE, at - 1);
      if (at < 0) break;
      const without = escaped.slice(0, at) + escaped.slice(at + 2);
      if (this.isLeaf(clean(without), node)) escaped = without;
    }
    return clean(escaped);
  }

  private isLeaf(source: string, node: Node): boolean {
    if (node.type.name.startsWith("table_")) {
      const text = this.withDefinitions(`| ${source} |\n|---|`);
      const table = parseMarkdown(text).doc.child(0);
      const cell = table.type.name === "table" ? table.child(0) : null;
      return cell?.childCount === 1 && isSameContent(cell.child(0), node);
    }
    const { doc } = parseMarkdown(this.withDefinitions(source));
    return doc.childCount - this.definitionCount === 1 && isSame(doc.child(0), node);
  }
}

/** HTML and definitions end at an empty line. */
const isOpen = ({ type }: Node) => ["toggle", "html_block", "footnote", "definition"].includes(type.name);

/** Right after a line of text, an empty item or a number other than 1 would be text, too. */
const needsGap = (previous: Node, source: string) =>
  !["heading", "code_block", "horizontal_rule", "table"].includes(previous.type.name) &&
  /^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(?:(?:[-*+]|\d+[.)])[ \t]*(?:\n|$)|(?!1[.)])\d+[.)])/.test(source);

const DELIMITERS: Record<string, string> = { left: ":--", center: ":-:", right: "--:" };

/** Whether two cells hold the same, whatever kind they are. */
const isSameContent = (a: Node, b: Node) =>
  isSame(schema.node("table_cell", null, a.content), schema.node("table_cell", null, b.content));

/** The end of a cell. */
const END = /<\/t[dh]\s*>$/i;

const isHtmlTable = (source: string) => /^<table[\s>]/i.test(source);

/** Whether a table with pipes takes the place of one in HTML, which can stand right below text. */
const isRewritten = (origin: Origin | undefined, source: string) => isHtmlTable(origin?.source ?? "") && !isHtmlTable(source);

/** Whether a table has the same rows with the same kinds of cells. */
const hasShapeOf = (table: Node, other: Node) =>
  table.childCount === other.childCount &&
  childrenOf(table).every((row, index) => {
    const before = other.child(index);
    const isKind = (cell: Node, column: number) => cell.type === before.child(column).type;
    return row.attrs.id === before.attrs.id && row.attrs.section === before.attrs.section && row.childCount === before.childCount && childrenOf(row).every(isKind);
  });

const between = (before = "", after = "") => [...(before ? [`</${before}>`] : []), ...(after ? [`<${after}>`] : [])];

/** The parts of a heading's source before and after its text, for both ways to write one. */
function splitHeading(source: string): [string, string, string] {
  const underlined = /^( {0,3})([\s\S]*?)([ \t]*\n {0,3}(?:=+|-+)[ \t]*)$/.exec(source);
  if (underlined) return [underlined[1], underlined[2], underlined[3]];
  const [, head = "", body = "", foot = ""] =
    /^( {0,3}#{1,6}[ \t]*)([\s\S]*?)((?:[ \t]+#+)?[ \t]*)$/.exec(source) ?? [];
  return [head, body, foot];
}

function splitSpaces(source: string): [string, string, string] {
  const [, head = "", body = "", foot = ""] = /^([ \t\n]*)([\s\S]*?)([ \t\n]*)$/.exec(source) ?? [];
  return [head, body, foot];
}

const asLabel = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase().toUpperCase();
const labelOf = (definition: string) => asLabel(/^\s*\[((?:\\.|[^\]\\])+)\]:/.exec(definition)?.[1] ?? "");

const numberOf = (head: string) => Number.parseInt(head, 10) || 0;

const indent = (text: string, space: string) =>
  text
    .split("\n")
    .map((line, index) => (index > 0 && line ? space + line : line))
    .join("\n");

/** The source of a list item with another space before it. */
const withMargin = (source: string, before: string, after: string) =>
  before === after
    ? source
    : source
        .split("\n")
        .map((line, index) => (index > 0 && line.startsWith(before) && line.trim() ? after + line.slice(before.length) : line))
        .join("\n");

const markerOf = (list: string) => /^\d*(\S)/.exec(list)?.[1];

const longestRun = (text: string, pattern: RegExp) =>
  Math.max(0, ...(text.match(pattern) ?? []).map((run) => run.length));

function writeCode(node: Node, origin: Origin | undefined): string {
  const text = node.textContent;
  const [, fence, info] = /^ {0,3}(`{3,}|~{3,})([^\n]*)/.exec(origin?.source ?? "") ?? [];
  if (origin && !fence && !node.attrs.info && text.trim() && !/^\s*\n|\n\s*$/.test(text)) {
    return `    ${indent(text, "    ")}`;
  }
  const isKept = info !== undefined && origin?.node.attrs.info === node.attrs.info;
  return fenced(text, `${fence ?? "```"}${isKept ? info : node.attrs.info}`);
}

/** Puts a text between fences. `first` is the line that opens it. */
function fenced(text: string, first: string): string {
  const [, fence, info] = /^(`+|~+)(.*)$/.exec(first) ?? ["", "```", first];
  const longest = longestRun(text, fence[0] === "~" ? /~+/g : /`+/g);
  const marks = fence[0].repeat(Math.max(fence.length, longest >= 3 ? longest + 1 : 3));
  return `${marks}${info}\n${text}${text ? "\n" : ""}${marks}`;
}

/** Symbols that start a block when they are the first in a line. */
function escapeLineStarts(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/^([ \t]*\d{1,9})([.)])(?=\s|$)/, `$1${ESCAPE}\\$2`)
        .replace(/^([ \t]*)([#>+\-=|:])/, `$1${ESCAPE}\\$2`),
    )
    .join("\n");
}

class InlineWriter {
  private result = "";
  private isInLink = false;

  constructor(
    private readonly options: { escape: boolean; isCell: boolean; isHeading: boolean; withTags: boolean; withAddresses: boolean },
    private readonly isLost: (reference: unknown) => boolean,
  ) {}

  /** Pipes end a cell everywhere, even in code. */
  private pipes(text: string, instead = "\\|"): string {
    return this.options.isCell ? text.replace(/\|/g, instead) : text;
  }

  write(parent: Node): string {
    // Only text can be code.
    const { code } = parent.type.schema.marks;
    const nodes = withOneForm(
      childrenOf(parent).map((node) => (node.isText ? node : node.mark(code.removeFromSet(node.marks)))),
    );
    // A line break at the end would be a backslash.
    const isLoose = (node: Node) =>
      node.isText ? /^[ \t]*$/.test(node.text ?? "") : isBreak(node) && !`${node.attrs.form ?? ""}`.startsWith("<");
    while (nodes.length && isLoose(nodes[nodes.length - 1])) nodes.pop();
    this.run(nodes, []);
    return this.result;
  }

  private run(nodes: Node[], open: readonly Mark[], next = ""): void {
    let index = 0;
    while (index < nodes.length) {
      const node = nodes[index];
      const left = node.marks.filter((mark) => !mark.isInSet(open));
      if (!left.length) {
        const after = nodes[index + 1];
        this.leaf(node, after ? edgeOf(after, open, true) : next);
        index += 1;
        continue;
      }
      // The format that lasts longest goes outside. Links go outside equals, code always inside.
      const lengthOf = (mark: Mark) => {
        let end = index + 1;
        const isLast = mark.type.name === "code";
        while (end < nodes.length) {
          const { marks } = nodes[end];
          // Nothing can start or end inside of code.
          if (isLast ? !Mark.sameSet(marks, node.marks) : !mark.isInSet(marks)) break;
          end += 1;
        }
        return end - index;
      };
      const rank = (mark: Mark) =>
        mark.type.name === "code" ? -1 : lengthOf(mark) + (mark.type.name === "link" ? 0.5 : 0);
      const mark = left.reduce((best, other) => (rank(other) > rank(best) ? other : best));
      const inside = nodes.slice(index, index + lengthOf(mark));
      const after = nodes[index + inside.length];
      this.format(mark, inside, [...open, mark], after ? edgeOf(after, open, true) : next);
      index += inside.length;
    }
  }

  private format(mark: Mark, nodes: Node[], open: readonly Mark[], next: string): void {
    switch (mark.type.name) {
      case "link":
        this.link(mark, nodes, open, next);
        break;
      case "code": {
        const text = this.pipes(nodes.map((node) => node.text ?? " ").join(""));
        const fence = "`".repeat(longestRun(text, /`+/g) + 1);
        const isPadded = /^`|`$/.test(text) || (/^ .* $/.test(text) && /[^ ]/.test(text));
        this.result += isPadded ? `${fence} ${text} ${fence}` : fence + text + fence;
        break;
      }
      case "tag":
        this.tag(mark.attrs.name as string, nodes, open);
        break;
      default:
        this.emphasis(mark, nodes, open, next);
    }
  }

  private tag(name: string, nodes: Node[], open: readonly Mark[]): void {
    this.result += `<${name}>`;
    this.run(nodes, open, "<");
    this.result += `</${name}>`;
  }

  private emphasis(mark: Mark, all: Node[], open: readonly Mark[], next: string): void {
    const { name } = mark.type;
    // Spaces at the edges would keep the marks from working.
    const [before, nodes, after] = trimSpaces(all, this.options.isHeading);
    this.result = /^\s*\S/.test(before) || before.includes("\n") ? this.result.replace(/[ \t]+$/, "") + before : this.result + before;
    if (nodes.length) {
      const form = mark.attrs.form as string;
      const lettersFor = (symbol: string) => ({
        before: lastOf(this.result),
        first: edgeOf(nodes[0], open, true, symbol),
        last: edgeOf(nodes[nodes.length - 1], open, false, symbol),
        after: after || next,
      });
      const isTag = /^[a-z]/.test(form) || this.options.withTags;
      const forms = name === "strike" ? [form, "~~"] : [form, "*"];
      const letter = isTag ? undefined : forms.find((other) => canMark(other, lettersFor(other[0])));
      const marks = letter && (name === "strong" ? letter.repeat(2) : letter);
      if (marks) {
        this.result += marks;
        this.run(nodes, open, marks[0]);
        this.result += marks;
      } else {
        this.tag(/^[a-z]/.test(form) ? form : name === "strike" ? "del" : name, nodes, open);
      }
    }
    this.result += after;
  }

  private link(mark: Mark, nodes: Node[], open: readonly Mark[], next: string): void {
    const { href, title, reference, auto } = mark.attrs as {
      href: string;
      title: string | null;
      reference: { label: string; kind: string } | null;
      auto: string | null;
    };
    const text = nodes.map(textOf).join("");
    const isAddress = [text, `mailto:${text}`, `http://${text}`].includes(href);
    // Programs would add the letters of a Korean particle to the address.
    const canEnd = href.startsWith("mailto:") ? /^[^\p{L}\p{N}_-]?$/u : /^[\s.,:;!?)*_~\]<]?$/;
    const isBare = auto === "bare" && canEnd.test(next);
    // Brackets need the whole address, such as https:// or a mail address.
    const isPlain = nodes.every(({ marks }) => marks.every((other) => other.isInSet(open)));
    // The first try may write these as they are, because most of them work.
    const isRisky = !this.options.withAddresses && (/[\\*~`[\]<>&|]/.test(text) || !/^\s?$/.test(next));
    if (!isRisky && auto && isPlain && !title && isAddress && (isBare || href !== `http://${text}`)) {
      this.result += isBare ? text : `<${text}>`;
      return;
    }
    this.result += "[";
    const start = this.result.length;
    this.isInLink = true;
    this.run(nodes, open, "]");
    this.isInLink = false;
    if (reference && !this.isLost(reference)) {
      const label = this.result.slice(start).replaceAll(ESCAPE, "").replace(/\s+/g, " ");
      const isLabel = reference.label.replace(/\s+/g, " ").toLowerCase() === label.toLowerCase();
      // Brackets right after it would be its address or its label.
      const end = { shortcut: /^[([]/.test(next) ? "[]" : "", collapsed: "[]" }[reference.kind];
      this.result += isLabel && end !== undefined ? `]${end}` : `][${reference.label}]`;
    } else {
      this.result += `](${this.pipes(writeAddress(href), "%7C")}${this.pipes(writeTitle(title))})`;
    }
  }

  private text(text: string): string {
    if (!this.options.escape) return text;
    if (this.options.withAddresses || this.isInLink) return escapeText(text);
    return text.split(ADDRESS).map((part, index) => (index % 2 ? part : escapeText(part))).join("");
  }

  /** Dollars alone do not work next to letters. */
  private formula(node: Node, next: string): string {
    const { value, dollars } = node.attrs as { value: string; dollars: string };
    const text = this.options.isCell ? value.replace(/(?<!\\)\|/g, "\\vert ") : value;
    const isFree = /(?:^|[\s(*_~`>|])$/.test(this.result) && !/^\w/.test(next) && !/\$|^\s|\s$/.test(text);
    if (!dollars.includes("`") && (isFree || !text.trim())) return dollars + text + dollars;
    const ticks = "`".repeat(longestRun(text, /`+/g) + 1);
    const space = /^`|`$|^ .*[^ ].* $/.test(text) ? " " : "";
    return `$${ticks}${space}${text}${space}${ticks}$`;
  }

  private leaf(node: Node, next: string): void {
    const { attrs } = node;
    switch (node.type.name) {
      case "text":
        // Spaces at the start of a line do not show, but could make code of it.
        this.result += this.text((node.text ?? "").replace(this.result.endsWith("\n") ? /^[ \t]+/ : "", ""));
        break;
      case "soft_break":
        this.result += "\n";
        break;
      case "hard_break": {
        const form = this.options.isHeading ? "<br>" : (attrs.form as string);
        this.result = this.result.replace(/[ \t]+$/, "");
        this.result += form.startsWith("<") ? form : `${form}\n`;
        break;
      }
      case "image": {
        if (attrs.more || (attrs.form && !attrs.reference)) {
          this.result += this.pipes(writeImage(node), "&#124;");
          break;
        }
        const reference = attrs.reference as { label: string; kind: string } | null;
        const alt = (attrs.alt as string).replace(/([[\]\\])/g, "\\$1");
        const title = this.pipes(writeTitle(attrs.title as string | null));
        const address = this.pipes(writeAddress(attrs.src as string), "%7C");
        if (!reference || this.isLost(reference)) this.result += `![${alt}](${address}${title})`;
        else if (reference.kind === "full") this.result += `![${alt}][${reference.label}]`;
        else this.result += `![${reference.label}]${reference.kind === "collapsed" ? "[]" : ""}`;
        break;
      }
      case "math_inline":
        this.result += this.formula(node, next);
        break;
      case "footnote_reference":
        this.result += `[^${attrs.label}]`;
        break;
      case "html_inline":
        this.result += attrs.value;
        break;
      default:
        throw new Error(`No Markdown for ${node.type.name}`);
    }
  }
}

/** CommonMark's rules for the places where symbols of emphasis work. */
function canMark(
  marks: string,
  letters: { before: string; first: string; last: string; after: string },
): boolean {
  const isSpace = (letter: string) => !letter || /^\s/.test(letter);
  const isPunctuation = (letter: string) => PUNCTUATION.test(letter);
  const isEdge = (letter: string) => isSpace(letter) || isPunctuation(letter);
  const { before, first, last, after } = letters;
  const works =
    (!isPunctuation(first) || isEdge(before)) && (!isPunctuation(last) || isEdge(firstOf(after)));
  // Underscores do not work inside words.
  return marks[0] === "_" ? works && isEdge(before) && isEdge(firstOf(after)) : works;
}

const textOf = (node: Node) => {
  if (node.isText) return node.text ?? "";
  return node.type.name.endsWith("_break") ? "\n" : "!";
};
/** Formats next to each other are one format, even if their authors used different symbols. */
function withOneForm(nodes: Node[]): Node[] {
  const result: Node[] = [];
  for (const node of nodes) {
    const before = result[result.length - 1]?.marks ?? [];
    const marks = node.marks.map((mark) =>
      "form" in mark.attrs ? (before.find(({ type }) => type === mark.type) ?? mark) : mark,
    );
    result.push(node.mark(marks));
  }
  return result;
}

/**
 * The first or last letter that a node is written with inside of formats that are open already.
 * The same symbols next to each other work as one, so `symbol` does not count.
 */
function edgeOf(node: Node, open: readonly Mark[], isStart: boolean, symbol = ""): string {
  const marks = node.marks.filter((mark) => !mark.isInSet(open));
  if (marks.some(({ type }) => type.name === "link")) return isStart ? "[" : ")";
  if (marks.some(({ type }) => type.name === "tag")) return isStart ? "<" : ">";
  if (marks.some(({ type }) => type.name === "code")) return "`";
  const other = marks.find(({ attrs }) => attrs.form && !attrs.form.startsWith(symbol || attrs.form));
  if (other) return /^[a-z]/.test(other.attrs.form) ? (isStart ? "<" : ">") : other.attrs.form[0];
  const text = textOf(node);
  const letter = isStart ? firstOf(text) : lastOf(text);
  // These get a backslash in front of them.
  return isStart && /[<*_~\]]/.test(letter) ? "\\" : letter;
}
const firstOf = (text: string) => Array.from(text.slice(0, 2))[0] ?? "";
const lastOf = (text: string) => Array.from(text.slice(-2)).at(-1) ?? "";

const isBreak = (node: Node) => node.type.name.endsWith("_break");
const breakOf = ({ type, attrs }: Node, isHeading: boolean) => {
  if (type.name === "hard_break" && isHeading) return "<br>";
  const form = type.name === "hard_break" ? (attrs.form as string) : "";
  return form.startsWith("<") ? form : `${form}\n`;
};

/** Splits the spaces off the edges of a run of nodes. */
function trimSpaces(nodes: Node[], isHeading: boolean): [string, Node[], string] {
  const inside = [...nodes];
  let before = "";
  let after = "";
  while (inside.length && (inside[0].isText || isBreak(inside[0]))) {
    if (isBreak(inside[0])) {
      before += breakOf(inside[0], isHeading);
      inside.shift();
      continue;
    }
    const text = inside[0].text ?? "";
    const space = /^\s*/.exec(text)?.[0] ?? "";
    before += space;
    if (space.length === text.length) {
      inside.shift();
    } else {
      inside[0] = inside[0].cut(space.length);
      break;
    }
  }
  while (inside.length && (inside[inside.length - 1].isText || isBreak(inside[inside.length - 1]))) {
    const last = inside[inside.length - 1];
    if (isBreak(last)) {
      after = breakOf(last, isHeading) + after;
      inside.pop();
      continue;
    }
    const text = last.text ?? "";
    const space = /\s*$/.exec(text)?.[0] ?? "";
    after = space + after;
    if (space.length === text.length) {
      inside.pop();
    } else {
      inside[inside.length - 1] = last.cut(0, text.length - space.length);
      break;
    }
  }
  return [before, inside, after];
}

function escapeText(text: string): string {
  return text
    .replace(/[\\`*_{}[\]<>~$|!]|&(?=#?\w+;)/g, `${ESCAPE}\\$&`);
}

function writeAddress(address: string): string {
  if (!address) return "<>";
  let depth = 0;
  for (const letter of address) {
    if (letter === "(") depth += 1;
    if (letter === ")") depth -= 1;
    if (depth < 0) break;
  }
  const text = address.replace(/\\(?=[!-/:-@[-`{-~])|&(?=#?\w+;)/g, "\\$&");
  if (!/[\s<>]/.test(address) && depth === 0) return text;
  return `<${text.replace(/[<>]/g, "\\$&").replace(/\n/g, "%0A")}>`;
}

const writeTitle = (title: string | null) =>
  title === null ? "" : ` "${title.replace(/(["\\])/g, "\\$1")}"`;

/** Whether the text reads back as the document it was written from. */
export const readsBack = (markdown: string, doc: Node) => isSame(parseMarkdown(markdown).doc, doc);
