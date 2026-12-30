import type {
  Definition,
  FootnoteDefinition,
  Html,
  List,
  ListItem,
  Nodes,
  Paragraph,
  PhrasingContent,
  Table,
} from "mdast";
import { Fragment, type Mark, type Node } from "prosemirror-model";
import { TableMap } from "prosemirror-tables";
import {
  CellReader,
  type HtmlTable,
  imageOf,
  isBalanced,
  isFormat,
  Odd,
  parseSummary,
  readTable,
  tagMark,
  type Token,
  tokensOf,
} from "./html";
import { schema } from "./schema";
import { parseSyntax } from "./syntax";

/** Where a block came from. Blocks that did not change since are written back from here. */
export interface Origin {
  node: Node;
  /** Its source, without the marks of the blocks around it. */
  source: string;
  /** The source between the block before it and this one. */
  gap: string;
  previous: string | null;
  /** The part of the source before the content, such as a list marker. */
  head: string;
  /** The spaces before a list item. */
  margin?: string;
}

export type Origins = Map<string, Origin>;

export interface ParsedDocument {
  doc: Node;
  origins: Origins;
}

/** Removes the marks of the blocks around it from one line. */
type Strip = (line: string) => string;

let lastId = 0;

export function parseMarkdown(markdown: string): ParsedDocument {
  const root = parseSyntax(markdown);
  const reader = new Reader(markdown, definitionsOf(root));
  const content = reader.blocks(root.children, (line) => line, 0);
  const last = root.children.at(-1);
  const tail = markdown.slice(last ? reader.end(last, (line) => line) : 0);
  return {
    doc: schema.node("doc", { tail }, content.length ? content : [schema.node("paragraph")]),
    origins: reader.origins,
  };
}

const startOf = (node: Nodes) => node.position?.start.offset ?? 0;
const endOf = (node: Nodes) => node.position?.end.offset ?? 0;

function definitionsOf(root: Nodes): Map<string, Definition> {
  const found = new Map<string, Definition>();
  const visit = (node: Nodes) => {
    if (node.type === "definition" && !found.has(node.identifier)) found.set(node.identifier, node);
    if ("children" in node) node.children.forEach(visit);
  };
  visit(root);
  return found;
}

const DETAILS = /^<details( open)?>\s*<summary>([\s\S]*?)<\/summary>\s*$/i;

class Reader {
  readonly origins: Origins = new Map();

  constructor(
    private readonly text: string,
    private readonly definitions: Map<string, Definition>,
  ) {}

  private slice(start: number, end: number, strip: Strip): string {
    const [first, ...rest] = this.text.slice(start, end).split("\n");
    return [first, ...rest.map(strip)].join("\n");
  }

  /** The end of a list or an item. In quotes, the parser counts the empty line after it, too. */
  end(node: Nodes, strip: Strip): number {
    let end = endOf(node);
    if (node.type !== "list" && node.type !== "listItem") return end;
    for (;;) {
      const line = this.text.lastIndexOf("\n", end - 1);
      if (line <= startOf(node) || strip(this.text.slice(line + 1, end)).trim()) return end;
      end = line;
    }
  }

  /** Creates a block and remembers its source. */
  private block(
    type: string,
    attrs: Record<string, unknown>,
    content: Node[],
    origin: Omit<Origin, "node" | "head"> & { head?: string },
  ): Node {
    const id = String((lastId += 1));
    const node = schema.node(type, { ...attrs, id }, content);
    this.origins.set(id, { head: "", ...origin, node });
    return node;
  }

  blocks(nodes: readonly Nodes[], strip: Strip, start: number): Node[] {
    const result: Node[] = [];
    let end = start;
    let previous: string | null = null;
    const add = (from: number, to: number, create: (origin: Omit<Origin, "node" | "head">) => Node) => {
      const node = create({
        source: this.slice(from, to, strip),
        gap: this.slice(end, from, strip),
        previous,
      });
      result.push(node);
      previous = node.attrs.id as string;
      end = to;
    };
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index];
      const isHtml = node.type === "html";
      const final = isHtml ? closingTable(nodes, index) : -1;
      const table = final < 0 ? null : this.htmlTable(nodes.slice(index, final + 1), strip);
      const last = isHtml && !table ? closingDetails(nodes, index) : -1;
      if (table) {
        add(startOf(node), endOf(nodes[final]), table);
        index = final;
      } else if (last > index) {
        add(startOf(node), endOf(nodes[last]), (origin) =>
          this.toggle(node as Html, nodes.slice(index + 1, last), strip, origin),
        );
        index = last;
      } else {
        add(startOf(node), this.end(node, strip), (origin) => this.convert(node, strip, origin));
      }
    }
    return result;
  }

  private convert(node: Nodes, strip: Strip, origin: Omit<Origin, "node" | "head">): Node {
    const { source } = origin;
    switch (node.type) {
      case "paragraph":
        return this.block("paragraph", {}, inRow(this.inline(node.children)), origin);
      case "heading":
        return this.block("heading", { level: node.depth }, this.inline(node.children), origin);
      case "thematicBreak":
        return this.block("horizontal_rule", {}, [], origin);
      case "code": {
        if (node.lang === "math" && node.value.trim()) {
          const [fence] = /^(?:`+|~+)[^\n]*/.exec(source) ?? ["```math"];
          return this.block("math_block", { value: node.value, fence }, [], origin);
        }
        const info = [node.lang, node.meta].filter(Boolean).join(" ");
        const content = node.value ? [schema.text(node.value)] : [];
        return this.block("code_block", { info }, content, origin);
      }
      case "math":
        return this.block("math_block", { value: node.value }, [], origin);
      case "html": {
        const images = node.value.split("\n").map((line) => imageOf(line.trim()));
        const isLine = images.every((image) => image !== null);
        if (!isLine) return this.block("html_block", { value: node.value }, [], origin);
        const content = images.flatMap((image, line) => [...(line > 0 ? [schema.node("soft_break", { isInRow: true })] : []), image as Node]);
        return this.block("paragraph", {}, content, origin);
      }
      case "yaml":
        return this.block("front_matter", { value: node.value }, [], origin);
      case "definition":
        return this.block("definition", { value: source }, [], origin);
      case "footnoteDefinition":
        return this.footnote(node, strip, origin);
      case "blockquote": {
        const inner: Strip = (line) => strip(line).replace(/^ {0,3}>[ \t]?/, "");
        const [first] = node.children;
        const kind = first?.type === "paragraph" && this.calloutKind(first);
        if (kind) return this.callout(node.children as [Paragraph, ...Nodes[]], kind, inner, origin);
        const content = this.blocks(node.children, inner, first ? startOf(first) : 0);
        return this.block("blockquote", {}, orEmpty(content), origin);
      }
      case "list":
        return this.list(node, strip, origin);
      case "table":
        return this.table(node, strip, origin);
      default:
        // Something new in the parser. It stays as it is.
        return this.block("html_block", { value: source }, [], origin);
    }
  }

  private calloutKind(paragraph: Paragraph): RegExpExecArray | null {
    const source = this.text.slice(startOf(paragraph), endOf(paragraph));
    return /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?=\n|$)/i.exec(source);
  }

  private callout(
    [first, ...others]: [Paragraph, ...Nodes[]],
    match: RegExpExecArray,
    strip: Strip,
    origin: Omit<Origin, "node" | "head">,
  ): Node {
    const [head, kind] = match;
    const start = startOf(first) + head.length;
    // The text after the first line is a paragraph of its own.
    const rest = afterLine(first.children);
    const nodes: Nodes[] = [...others];
    if (rest.length) {
      const line = this.text.indexOf("\n", start) + 1;
      const text = this.text.slice(line, endOf(first)).split("\n", 1)[0];
      const offset = line + text.length - strip(text).length;
      const { start: from, end } = positionOf(first);
      nodes.unshift({
        type: "paragraph",
        children: rest,
        position: { start: { ...from, offset }, end },
      });
    }
    const content = this.blocks(nodes, strip, start);
    return this.block("callout", { kind: kind.toUpperCase() }, orEmpty(content), { ...origin, head });
  }

  private toggle(
    opening: Html,
    children: Nodes[],
    strip: Strip,
    origin: Omit<Origin, "node" | "head">,
  ): Node {
    const [, open, summary] = DETAILS.exec(opening.value) ?? [];
    const title = schema.node("toggle_title", null, parseSummary(summary));
    const head = this.slice(startOf(opening), endOf(opening), strip);
    const content = this.blocks(children, strip, endOf(opening));
    return this.block("toggle", { open: Boolean(open) }, [title, ...orEmpty(content)], {
      ...origin,
      head,
    });
  }

  private footnote(node: FootnoteDefinition, strip: Strip, origin: Omit<Origin, "node" | "head">): Node {
    const [first] = node.children;
    const head = this.text.slice(startOf(node), first ? startOf(first) : endOf(node));
    const inner: Strip = (line) => strip(line).replace(/^(\t| {1,4})/, "");
    const content = this.blocks(node.children, inner, first ? startOf(first) : 0);
    const label = /^\[\^(.*?)\]:/.exec(head)?.[1] ?? node.label ?? node.identifier;
    return this.block("footnote", { label }, orEmpty(content), { ...origin, head });
  }

  private list(list: List, strip: Strip, origin: Omit<Origin, "node" | "head">): Node {
    let end = startOf(list);
    let previous: string | null = null;
    const items = list.children.map((item) => {
      const node = this.item(item, strip, {
        source: this.slice(startOf(item), this.end(item, strip), strip),
        gap: this.slice(end, startOf(item), strip),
        previous,
      });
      previous = node.attrs.id as string;
      end = this.end(item, strip);
      return node;
    });
    const attrs = { ordered: Boolean(list.ordered), start: list.start ?? 1 };
    return this.block("list", attrs, items, origin);
  }

  private item(item: ListItem, strip: Strip, origin: Omit<Origin, "node" | "head">): Node {
    const [first] = item.children;
    const line = origin.source.split("\n", 1)[0];
    const head = markerOf(line, item.checked !== null && item.checked !== undefined);
    const start = startOf(item);
    const before = strip(this.text.slice(this.text.lastIndexOf("\n", start - 1) + 1, start));
    const margin = /^[ \t]*$/.test(before) ? before : "";
    const width = columnsOf(margin + (/^\S+[ \t]*/.exec(head)?.[0] ?? "- "));
    const inner: Strip = (text) => stripColumns(strip(text), width);
    // Other programs show a box only if there is text after it.
    const box = /^\S+[ \t]+\[([ xX])\]\s*$/.exec(origin.source);
    if (box) {
      const attrs = { checked: box[1] !== " " };
      return this.block("list_item", attrs, orEmpty([]), { ...origin, head: `${head}[${box[1]}]`, margin });
    }
    const [, own] = /^\[([ xX])\]\s*$/.exec(first?.type === "paragraph" ? this.text.slice(startOf(first), endOf(first)) : "") ?? [];
    if (own) {
      const rest = item.children.slice(1);
      const content = [schema.node("paragraph"), ...this.blocks(rest, inner, rest[0] ? startOf(rest[0]) : 0)];
      return this.block("list_item", { checked: own !== " " }, content, { ...origin, head: `${head}[${own}]`, margin });
    }
    const content = this.blocks(item.children, inner, first ? startOf(first) : 0);
    return this.block("list_item", { checked: item.checked ?? null }, orEmpty(content), {
      ...origin,
      head,
      margin,
    });
  }

  /** A table in HTML, perhaps with Markdown between empty lines, or null if some of it would be lost. */
  private htmlTable(nodes: readonly Nodes[], strip: Strip): ((origin: Omit<Origin, "node" | "head">) => Node) | null {
    const [first] = nodes;
    const source = this.slice(startOf(first), endOf(nodes[nodes.length - 1]), strip);
    const tokens: Token[] = [];
    let table: HtmlTable;
    try {
      let at = 0;
      let end = startOf(first);
      for (let index = 0; index < nodes.length; index += 1) {
        const node = nodes[index];
        const last = node.type === "html" ? Math.max(index, closingDetails(nodes, index)) : index;
        at += this.slice(end, startOf(node), strip).length;
        const own = this.slice(startOf(node), endOf(nodes[last]), strip);
        const parts = node.type === "html" && last === index ? tokensOf(own, at) : null;
        if (parts && !(index > 0 && isApart(parts))) tokens.push(...parts);
        else tokens.push({ kind: "blocks", name: "", source: own, start: at, end: at + own.length, blocks: nodes.slice(index, last + 1) });
        at += own.length;
        end = endOf(nodes[last]);
        index = last;
      }
      if (tokens.some(({ source: own, start, end: to }) => source.slice(start, to) !== own)) return null;
      table = readTable(tokens, source);
      const read = (token: Token) => {
        const blocks = token.blocks ?? [];
        return this.blocks(blocks, strip, startOf(blocks[0]));
      };
      const rows = table.rows.map((row) => row.cells.map(({ content, from, to }) => contentOf(content, source.slice(from, to), read)));
      const width = this.widthOf(table, rows);
      return (origin) => this.htmlRows(table, rows, width, origin);
    } catch (error) {
      if (error instanceof Odd) return null;
      throw error;
    }
  }

  /** The number of columns. Cells on top of each other or past the last row throw. */
  private widthOf(table: HtmlTable, contents: Node[][][]): number[] {
    const rows = table.rows.map(({ cells }, row) =>
      schema.nodes.table_row.create(
        null,
        cells.map(({ attrs }, index) => schema.nodes.table_cell.create(attrs, contents[row][index])),
      ),
    );
    const { problems, width, map } = TableMap.get(schema.nodes.table.create(null, rows));
    if (problems?.some(({ type }) => type !== "missing") || !width) throw new Odd();
    return rows.map((_, row) => map.slice(row * width, (row + 1) * width).filter((place) => place === 0).length);
  }

  private htmlRows(table: HtmlTable, contents: Node[][][], missing: number[], origin: Omit<Origin, "node" | "head">): Node {
    const { source } = origin;
    let previous: string | null = null;
    let end = 0;
    const rows = table.rows.map((row, index) => {
      let before: string | null = null;
      let last = row.from;
      const cells = row.cells.map((cell, column) => {
        const node = this.block(cell.isHeader ? "table_header" : "table_cell", cell.attrs, contents[index][column], {
          source: source.slice(cell.start, cell.end),
          gap: source.slice(last, cell.start),
          previous: before,
          head: source.slice(cell.start, cell.from),
        });
        before = node.attrs.id as string;
        last = cell.end;
        return node;
      });
      // Browsers leave these places empty. Here, somebody can write there.
      for (let count = missing[index]; count > 0; count -= 1) cells.push(schema.nodes.table_cell.createAndFill() as Node);
      const node = this.block("table_row", row.attrs, cells, {
        source: source.slice(row.start, row.end),
        gap: source.slice(end, row.start),
        previous,
        head: source.slice(row.start, row.from),
      });
      previous = node.attrs.id as string;
      end = row.end;
      return node;
    });
    return this.block("table", table.attrs, rows, origin);
  }

  private table(table: Table, strip: Strip, origin: Omit<Origin, "node" | "head">): Node {
    const align = table.align ?? [];
    const width = Math.max(...table.children.map((row) => row.children.length));
    const [headRow] = table.children;
    const second = table.children[1];
    let previous: string | null = null;
    const rows = table.children.map((row, index) => {
      const cells = Array.from({ length: width }, (_, column) =>
        schema.node(
          index === 0 ? "table_header" : "table_cell",
          { align: align[column] ?? null },
          schema.node("paragraph", null, this.inline(row.children[column]?.children ?? [])),
        ),
      );
      const node = this.block("table_row", {}, cells, {
        source: this.slice(startOf(row), endOf(row), strip),
        gap: "\n",
        previous,
      });
      previous = node.attrs.id as string;
      return node;
    });
    // The line below the header is not a row in the tree.
    const between = this.slice(endOf(headRow), second ? startOf(second) : endOf(table), strip);
    return this.block("table", {}, rows, { ...origin, head: between.replace(/^\n|\n[ \t]*$/g, "") });
  }

  private inline(nodes: readonly PhrasingContent[], marks: readonly Mark[] = []): Node[] {
    const result: Node[] = [];
    const add = (type: string, attrs: Record<string, unknown>) =>
      result.push(schema.node(type, attrs, undefined, marks));
    const mark = (type: string, attrs: Record<string, unknown> | null = null) =>
      schema.marks[type].create(attrs).addToSet(marks);
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index];
      const source = this.text.slice(startOf(node), endOf(node));
      switch (node.type) {
        case "text":
          for (const [line, text] of node.value.split("\n").entries()) {
            if (line > 0) add("soft_break", {});
            if (text) result.push(schema.text(text, marks));
          }
          break;
        case "strong":
          result.push(...this.inline(node.children, mark("strong", { form: source[0] })));
          break;
        case "emphasis":
          result.push(...this.inline(node.children, mark("em", { form: source[0] })));
          break;
        case "delete":
          result.push(
            ...this.inline(node.children, mark("strike", { form: source.startsWith("~~") ? "~~" : "~" })),
          );
          break;
        case "inlineCode":
          if (node.value) {
            result.push(schema.text(node.value.replace(/\s*\n\s*/g, " "), mark("code")));
          }
          break;
        case "break":
          add("hard_break", { form: source.startsWith("\\") ? "\\" : "  " });
          break;
        case "link": {
          const auto = source.startsWith("<") ? "angle" : source.startsWith("[") ? null : "bare";
          this.link(node, { href: node.url, title: node.title ?? null, auto }, source, marks, result);
          break;
        }
        case "linkReference": {
          const target = this.definitions.get(node.identifier);
          const attrs = {
            href: target?.url ?? "",
            title: target?.title ?? null,
            reference: { label: node.label ?? node.identifier, kind: node.referenceType },
          };
          this.link(node, attrs, source, marks, result);
          break;
        }
        case "image":
          add("image", { src: node.url, alt: node.alt ?? "", title: node.title ?? null });
          break;
        case "imageReference": {
          const target = this.definitions.get(node.identifier);
          add("image", {
            src: target?.url ?? "",
            alt: node.alt ?? "",
            title: target?.title ?? null,
            reference: { label: node.label ?? node.identifier, kind: node.referenceType },
          });
          break;
        }
        case "inlineMath": {
          const [dollars] = /^\$+`*/.exec(source) ?? ["$"];
          // Like in code, a space on both sides is not a part of it.
          const value = dollars.includes("`") ? node.value.replace(/\n/g, " ").replace(/^ (.*[^ ].*) $/, "$1") : node.value;
          add("math_inline", { value, dollars });
          break;
        }
        case "footnoteReference":
          add("footnote_reference", { label: node.label ?? node.identifier });
          break;
        case "html": {
          const close = closingTag(nodes, index);
          const image = imageOf(node.value);
          if (/^<br\s*\/?>$/i.test(node.value)) add("hard_break", { form: node.value });
          else if (image) result.push(image.mark(marks));
          else if (close > index) {
            const inner = nodes.slice(index + 1, close);
            result.push(...this.inline(inner, tagMark(node.value.slice(1, -1).toLowerCase()).addToSet(marks)));
            index = close;
          } else add("html_inline", { value: node.value.replace(/\n[ \t]+/g, "\n") });
          break;
        }
        default:
          add("html_inline", { value: source });
      }
    }
    return result;
  }

  private link(
    node: Extract<PhrasingContent, { type: "link" | "linkReference" }>,
    attrs: Record<string, unknown>,
    source: string,
    marks: readonly Mark[],
    result: Node[],
  ): void {
    const content = this.inline(node.children, schema.marks.link.create(attrs).addToSet(marks));
    // A link without text cannot be a mark.
    if (content.length) result.push(...content);
    else result.push(schema.node("html_inline", { value: source }, undefined, marks));
  }
}

const orEmpty = (content: Node[]) => (content.length ? content : [schema.node("paragraph")]);

/** Lines of nothing but pictures, such as badges, stay next to each other. */
function inRow(content: Node[]): Node[] {
  const isBreak = (node: Node) => node.type.name === "soft_break";
  if (!content.every((node) => isBreak(node) || node.type.name === "image")) return content;
  return content.map((node) => (isBreak(node) ? node.type.create({ isInRow: true }, null, node.marks) : node));
}

const positionOf = (node: Nodes) => {
  if (!node.position) throw new Error("No position");
  return node.position;
};

function contentOf(tokens: readonly Token[], source: string, read: (token: Token) => Node[]): Node[] {
  try {
    const content = orEmpty(new CellReader(tokens, read).blocks());
    if (!schema.nodes.table_cell.validContent(Fragment.from(content))) throw new Odd();
    return content;
  } catch (error) {
    if (!(error instanceof Odd) || !isBalanced(tokens)) throw error;
    // Only this cell stays as it is.
    return [schema.node("html_block", { value: source.trim() })];
  }
}

/** Whether HTML between two empty lines in a cell is a block for itself, which stays as it is. */
function isApart(tokens: readonly Token[]): boolean {
  if (!isBalanced(tokens) || tokens.every(({ kind }) => kind === "text")) return false;
  try {
    new CellReader(tokens, () => []).blocks();
    return false;
  } catch (error) {
    if (error instanceof Odd) return true;
    throw error;
  }
}

/** The index of the node that ends the table which starts at `start`, or -1. */
function closingTable(nodes: readonly Nodes[], start: number): number {
  if (!/^<table[\s>]/i.test((nodes[start] as Html).value)) return -1;
  for (let index = start; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node.type === "html" && /<\/table>/i.test(node.value)) return index;
  }
  return -1;
}

/** The index of the </details> that ends the one at `start`, or -1. */
function closingDetails(nodes: readonly Nodes[], start: number): number {
  if (!DETAILS.test((nodes[start] as Html).value)) return -1;
  let depth = 0;
  for (let index = start; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node.type !== "html") continue;
    depth += (node.value.match(/<details\b/gi) ?? []).length;
    depth -= (node.value.match(/<\/details>/gi) ?? []).length;
    if (depth === 0) return /^<\/details>\s*$/i.test(node.value) ? index : -1;
  }
  return -1;
}

/** The index of the tag that ends the one at `start`, if it is one that can be shown as a format. */
function closingTag(nodes: readonly PhrasingContent[], start: number): number {
  const name = /^<([a-z]+)>$/i.exec((nodes[start] as Html).value)?.[1].toLowerCase();
  if (!name || !isFormat(name)) return -1;
  let depth = 0;
  for (let index = start; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node.type !== "html") continue;
    if (node.value.toLowerCase() === `<${name}>`) depth += 1;
    if (node.value.toLowerCase() === `</${name}>`) depth -= 1;
    // Nothing between them would be lost without a trace.
    if (depth === 0) return index > start + 1 ? index : -1;
  }
  return -1;
}

/** What follows the first line of a paragraph. */
function afterLine(nodes: readonly PhrasingContent[]): PhrasingContent[] {
  for (const [index, node] of nodes.entries()) {
    if (node.type === "break") return nodes.slice(index + 1);
    if (node.type !== "text" || !node.value.includes("\n")) continue;
    const at = node.value.indexOf("\n") + 1;
    const value = node.value.slice(at);
    return [...(value ? [{ ...node, value }] : []), ...nodes.slice(index + 1)];
  }
  return [];
}

function markerOf(line: string, isTask: boolean): string {
  const [marker] = /^(?:[*+-]|\d{1,9}[.)])/.exec(line) ?? ["-"];
  const [space] = /^[ \t]*/.exec(line.slice(marker.length)) ?? [""];
  const rest = line.slice(marker.length + space.length);
  // More than four columns are one space and an indented code block.
  const isCode = columnsOf(marker + space) - marker.length > 4;
  const head = marker + (isCode || !rest ? space.slice(0, 1) : space);
  return isTask ? head + (/^\[[ xX]\][ \t]?/.exec(rest)?.[0] ?? "") : head;
}

export function columnsOf(text: string): number {
  let columns = 0;
  for (const letter of text) columns += letter === "\t" ? 4 - (columns % 4) : 1;
  return columns;
}

function stripColumns(line: string, width: number): string {
  let columns = 0;
  let index = 0;
  while (columns < width && (line[index] === " " || line[index] === "\t")) {
    columns += line[index] === "\t" ? 4 - (columns % 4) : 1;
    index += 1;
  }
  return " ".repeat(Math.max(0, columns - width)) + line.slice(index);
}
