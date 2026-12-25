import type { Nodes } from "mdast";
import { Mark, type Node } from "prosemirror-model";
import { asHtml, attributesOf, decodeEntities, isMore, KEPT } from "./entities";
import { INLINE_TAGS, schema } from "./schema";

const { nodes, marks } = schema;

const HTML_MARKS: Record<string, string> = {
  strong: "strong",
  b: "strong",
  em: "em",
  i: "em",
  del: "strike",
  s: "strike",
};
export const isFormat = (name: string) => name in HTML_MARKS || INLINE_TAGS.includes(name);

export function tagMark(name: string): Mark {
  const type = HTML_MARKS[name];
  return type ? marks[type].create({ form: name }) : marks.tag.create({ name });
}

// Images

const imageMore = (attrs: Record<string, string>) => moreOf("img", attrs);

/** An <img> as an image, or null if it says something that would be lost. */
export function imageOf(tag: string): Node | null {
  const { src, alt = "", title = null, ...others } = attributesOf(tag);
  const more = imageMore(others);
  if (!src || more === null || !/^<img\s[^<>]*>$/i.test(tag)) return null;
  return nodes.image.create({ src, alt, title, more, form: tag.includes("\n") ? null : tag });
}

const nameAttribute = (name: string, value: unknown) => (value === null || value === "" ? "" : ` ${name}="${asHtml(String(value))}"`);

export function writeImage(node: Node): string {
  const { src, alt, title, more, form } = node.attrs as Record<string, string | null>;
  const own = form && imageOf(form);
  if (form && own && own.type.create({ ...own.attrs, reference: node.attrs.reference }).sameMarkup(node)) return form;
  return `<img src="${asHtml(src ?? "")}"${nameAttribute("alt", alt)}${nameAttribute("title", title)}${more}>`;
}

/** Attributes that are kept, in one form, or null if there are others. */
function moreOf(name: string, attrs: Record<string, string>): string | null {
  const names = Object.keys(attrs);
  if (names.some((key) => !KEPT[name].includes(key))) return null;
  const more = names.sort().map((key) => ` ${key}${attrs[key] ? `="${asHtml(attrs[key])}"` : ""}`).join("");
  return isMore(more) ? more : null;
}

// Titles of toggles, and captions

/** What a tag in a <summary> stands for, or null for HTML that has no form here. */
function summaryPart(tag: string): Mark | Node | null {
  const [, name = "", rest = ""] = /^<\/?([a-z]+)((?:\s[a-z]+="[^"<>]*")*)\s*\/?>$/i.exec(tag) ?? [];
  const kind = name.toLowerCase();
  if (kind === "img") return imageOf(tag);
  const { href, title = null, ...others } = attributesOf(rest);
  if (Object.keys(others).length) return null;
  if (kind === "a") return href === undefined && !tag.startsWith("</") ? null : marks.link.create({ href: href ?? "", title });
  if (rest) return null;
  if (kind === "code") return marks.code.create();
  return isFormat(kind) ? tagMark(kind) : null;
}

/** Text and simple formats of a <summary>. HTML that says more stays visible as text. */
export function parseSummary(html = ""): Node[] {
  const result: Node[] = [];
  let open: readonly Mark[] = [];
  for (const [part] of html.replace(/^[ \t\r\n\f]+|[ \t\r\n\f]+$/g, "").matchAll(/<\/?[a-z][^<>]*>|[^<]+|</gi)) {
    const known = part.startsWith("<") ? summaryPart(part) : null;
    const isEnd = part.startsWith("</");
    if (known instanceof Mark && (!isEnd || known.type.isInSet(open))) {
      open = isEnd ? known.type.removeFromSet(open) : known.addToSet(open);
    } else if (known && !(known instanceof Mark)) result.push(known.mark(open));
    else {
      const text = decodeEntities(part).replace(/[ \t\r\n\f]+/g, " ");
      if (text) result.push(schema.text(text, open));
    }
  }
  return result;
}

const SHORT_TAGS: Record<string, string> = { strong: "b", em: "i", strike: "del", code: "code" };
const isTag = (form: unknown): form is string => /^[a-z]/.test(String(form ?? "."));

/** Text with its formats as HTML. Breaks only work in cells. */
export function writeInline(parent: Node): string {
  let result = "";
  let open: Mark[] = [];
  const nameOf = ({ type, attrs }: Mark) =>
    type.name === "link" ? "a" : ((attrs.name as string) ?? (isTag(attrs.form) ? attrs.form : SHORT_TAGS[type.name]));
  const closeTo = (count: number) => {
    for (const mark of open.slice(count).reverse()) result += `</${nameOf(mark)}>`;
    open = open.slice(0, count);
  };
  parent.forEach((node) => {
    let kept = 0;
    while (kept < open.length && open[kept].isInSet(node.marks)) kept += 1;
    closeTo(kept);
    for (const mark of node.marks.filter((other) => !other.isInSet(open))) {
      const { href, title } = mark.attrs as Record<string, string | null>;
      result += mark.type.name === "link" ? `<a href="${asHtml(href ?? "")}"${nameAttribute("title", title)}>` : `<${nameOf(mark)}>`;
      open.push(mark);
    }
    if (node.type === nodes.image) result += writeImage(node);
    else if (node.type === nodes.hard_break) result += "<br>";
    else result += asHtml(node.isText ? (node.text ?? "") : (node.type.spec.leafText?.(node) ?? ""))
      .replaceAll("&quot;", '"')
      .replaceAll("\u00a0", "&nbsp;");
  });
  closeTo(0);
  return result;
}

/** A caption as people edit it: without entities, unless it has tags. */
export const readCaption = (html: string | null) => (html && !/<\w/.test(html) ? decodeEntities(html) : (html ?? ""));
export const writeCaption = (text: string) => (/<\w/.test(text) ? text.replace(/\s*\n\s*/g, " ") : asHtml(text)).trim() || null;

/** Whether HTML can say all that a text says. Formulas and links by reference only work in Markdown. */
function isHtmlText(text: Node): boolean {
  let result = true;
  text.forEach((node) => {
    const isKnown = node.isText || node.type === nodes.image || node.type.name.endsWith("_break");
    result &&= isKnown && !node.attrs.reference && !node.marks.some(({ attrs }) => attrs.reference);
  });
  return result;
}

/** The blocks in a cell as HTML without empty lines, or null if they need Markdown. */
export function writeBlocks(parent: Node): string | null {
  let paragraphs = 0;
  parent.forEach(({ type }) => (paragraphs += type === nodes.paragraph ? 1 : 0));
  const isLoose = paragraphs === 1 && parent.firstChild?.type === nodes.paragraph;
  const parts: (string | null)[] = [];
  const inside = (name: string, node: Node, attributes = "") => {
    const content = writeBlocks(node);
    return content === null ? null : `<${name}${attributes}>${content}</${name}>`;
  };
  parent.forEach((node) => {
    switch (node.type) {
      case nodes.paragraph:
      case nodes.heading: {
        const text = writeInline(node).replace(/^[ \t\n]+|[ \t\n]+$/g, "");
        const name = node.type === nodes.heading ? `h${node.attrs.level}` : "p";
        if (!isHtmlText(node)) parts.push(null);
        else if (text) parts.push(isLoose && name === "p" ? text : `<${name}>${text}</${name}>`);
        break;
      }
      case nodes.list: {
        const { ordered, start } = node.attrs;
        const name = ordered ? "ol" : "ul";
        const items: (string | null)[] = [];
        node.forEach((item) => items.push(item.attrs.checked === null ? inside("li", item) : null));
        parts.push(items.includes(null) ? null : `<${name}${ordered && start !== 1 ? ` start="${start}"` : ""}>${items.join("")}</${name}>`);
        break;
      }
      case nodes.code_block: {
        const text = node.textContent;
        const isKept = text && !/^[ \t]*\n|\n[ \t]*(?:\n|$)/.test(text);
        const lines = text.split("\n").map(asHtml).join("\n").replaceAll("&quot;", '"');
        parts.push(isKept ? `<pre${nameAttribute("lang", node.attrs.info)}><code>${lines}</code></pre>` : null);
        break;
      }
      case nodes.blockquote:
        parts.push(inside("blockquote", node));
        break;
      case nodes.horizontal_rule:
        parts.push("<hr>");
        break;
      default:
        parts.push(null);
    }
  });
  return parts.includes(null) ? null : parts.join("");
}

// Tables

/** HTML that has no form here, or none that would keep all of it. */
export class Odd extends Error {}

/** A piece of HTML with its place in the source, or blocks of Markdown between empty lines. */
export interface Token {
  kind: "text" | "open" | "close" | "blocks";
  /** The name of a tag, in small letters. */
  name: string;
  source: string;
  start: number;
  end: number;
  blocks?: readonly Nodes[];
}

const isSpace = (text: string) => /^[ \t\r\n\f]*$/.test(text);

const PIECE = /<(\/?)([a-z][a-z\d]*)((?:\s+[a-z][a-z\d:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>|[^<]+|</gi;

export function tokensOf(html: string, start: number): Token[] {
  if (html.includes("<!")) throw new Odd();
  return [...html.matchAll(PIECE)].map(([source, slash, name, attributes], index, all) => {
    const from = start + (all[index].index ?? 0);
    const kind = name === undefined ? "text" : slash ? "close" : "open";
    if (slash && attributes) throw new Odd();
    return { kind, name: name?.toLowerCase() ?? "", source, start: from, end: from + source.length };
  });
}

export interface HtmlPart {
  start: number;
  /** Where its content begins and ends. */
  from: number;
  to: number;
  end: number;
  attrs: Record<string, unknown>;
}
export interface HtmlRow extends HtmlPart {
  cells: (HtmlPart & { isHeader: boolean; content: Token[] })[];
}
export interface HtmlTable {
  attrs: Record<string, unknown>;
  rows: HtmlRow[];
}

const NUMBER = /^[1-9]\d{0,2}$/;

function moreIn(name: string, attrs: Record<string, string>): string {
  const more = moreOf(name, attrs);
  if (more === null) throw new Odd();
  return more;
}

function cellAttributes(tag: string): Record<string, unknown> {
  const { colspan = "1", rowspan = "1", align, style, ...others } = attributesOf(tag);
  const side = style === undefined ? align : /^\s*text-align\s*:\s*(\w+)\s*;?\s*$/i.exec(style)?.[1];
  const isKnown = side === undefined ? style === undefined : /^(left|center|right)$/i.test(side) && !(align && style);
  if (!isKnown || !NUMBER.test(colspan) || !NUMBER.test(rowspan)) throw new Odd();
  return { colspan: Number(colspan), rowspan: Number(rowspan), align: side?.toLowerCase() ?? null, more: moreIn("td", others) };
}

/** Reads a table whose parts are all closed and known. Everything else throws. */
export function readTable(tokens: Token[], source: string): HtmlTable {
  let at = 0;
  const isAt = (kind: Token["kind"], ...names: string[]) => {
    const token = tokens[at];
    return token?.kind === kind && names.includes(token.name);
  };
  const skipSpace = () => {
    while (tokens[at]?.kind === "text" && isSpace(tokens[at].source)) at += 1;
  };
  const take = (kind: Token["kind"], ...names: string[]): Token => {
    skipSpace();
    if (!isAt(kind, ...names)) throw new Odd();
    at += 1;
    return tokens[at - 1];
  };
  const isNext = (...names: string[]) => (skipSpace(), isAt("open", ...names));
  const plain = (token: Token) => {
    if (Object.keys(attributesOf(token.source)).length) throw new Odd();
    return token;
  };
  /** What stands between a tag and the one that ends it. */
  const until = (name: string): [Token[], Token] => {
    const first = at;
    while (tokens[at] && !isAt("close", name)) {
      if (["table", "td", "th", "tr"].includes(tokens[at].name)) throw new Odd();
      at += 1;
    }
    return [tokens.slice(first, at), take("close", name)];
  };

  const table = take("open", "table");
  const attrs: Record<string, unknown> = { form: "html", more: moreIn("table", attributesOf(table.source)) };
  if (isNext("caption")) {
    const { end } = plain(take("open", "caption"));
    const [, close] = until("caption");
    attrs.caption = source.slice(end, close.start).trim().replace(/\s*\n\s*/g, " ") || null;
  }
  if (isNext("colgroup")) {
    plain(take("open", "colgroup"));
    const cols: string[] = [];
    while (isNext("col")) {
      const { width, style, ...others } = attributesOf(take("open", "col").source);
      const own = style === undefined ? width : /^\s*width\s*:\s*([\d.]+(?:%|px))\s*;?\s*$/i.exec(style)?.[1];
      if (Object.keys(others).length || (style && (width || !own))) throw new Odd();
      cols.push(own ?? "");
    }
    take("close", "colgroup");
    if (cols.length) attrs.cols = cols;
  }

  const rows: HtmlRow[] = [];
  const readRow = (): HtmlRow => {
    const open = take("open", "tr");
    const cells: HtmlRow["cells"] = [];
    while (isNext("td", "th")) {
      const cell = take("open", "td", "th");
      const [content, close] = until(cell.name);
      cells.push({
        start: cell.start,
        from: cell.end,
        to: close.start,
        end: close.end,
        attrs: cellAttributes(cell.source),
        isHeader: cell.name === "th",
        content,
      });
    }
    const close = take("close", "tr");
    return { start: open.start, from: open.end, to: close.start, end: close.end, cells, attrs: { more: moreIn("tr", attributesOf(open.source)) } };
  };
  /** Browsers end a cell with its section. */
  const add = (section: HtmlRow[]) => {
    section.forEach(({ cells }, row) => {
      if (cells.some(({ attrs: { rowspan } }) => row + (rowspan as number) > section.length)) throw new Odd();
    });
    rows.push(...section);
  };
  const readRows = () => {
    const section: HtmlRow[] = [];
    while (isNext("tr")) section.push(readRow());
    return section;
  };
  add(readRows());
  let left = rows.length ? [] : ["thead", "tbody", "tfoot"];
  while (isNext(...left)) {
    const { name } = plain(take("open", ...left));
    left = left.slice(left.indexOf(name) + 1);
    const section = readRows();
    take("close", name);
    add(section);
    for (const row of section) {
      const isUsual = name === "thead" && row.cells.length > 0 && row.cells.every(({ isHeader }) => isHeader);
      if (name !== "tbody" && !isUsual) row.attrs.section = name;
    }
  }
  take("close", "table");
  skipSpace();
  if (tokens[at] || !rows.length) throw new Odd();
  return { attrs, rows };
}

// What is in a cell

const BLOCKS = new Set("p h1 h2 h3 h4 h5 h6 ul ol pre blockquote hr".split(" "));

const paragraph = (content: Node[]) => nodes.paragraph.create(null, content);

/** Without the spaces that a browser does not show. */
function trimmed(content: Node[]): Node[] {
  const result: Node[] = [];
  content.forEach((node, index) => {
    if (!node.isText) return result.push(node);
    let text = node.text ?? "";
    if (index === 0 || content[index - 1].type === nodes.hard_break) text = text.replace(/^[ \t]+/, "");
    if (index === content.length - 1 || content[index + 1].type === nodes.hard_break) text = text.replace(/[ \t]+$/, "");
    if (text) result.push(schema.text(text, node.marks));
    return undefined;
  });
  return result;
}

/** Reads the content of a cell. `read` turns blocks of Markdown into nodes. */
export class CellReader {
  private at = 0;

  constructor(
    private readonly tokens: readonly Token[],
    private readonly read: (token: Token) => Node[],
  ) {}

  blocks(end?: string): Node[] {
    const result: Node[] = [];
    let line: Node[] = [];
    const flush = () => {
      const content = trimmed(line);
      if (content.length) result.push(paragraph(content));
      line = [];
    };
    for (;;) {
      const token = this.tokens[this.at];
      if (!token) {
        if (end) throw new Odd();
        break;
      }
      if (token.kind === "close") {
        if (token.name !== end) throw new Odd();
        this.at += 1;
        break;
      }
      if (token.blocks) {
        flush();
        this.at += 1;
        result.push(...this.read(token));
      } else if (token.kind === "open" && BLOCKS.has(token.name)) {
        flush();
        this.at += 1;
        result.push(...this.block(token));
      } else line.push(...this.inline([]));
    }
    flush();
    return result;
  }

  /** The attributes of a tag, if there are no others than these. */
  private attributes(token: Token, ...names: string[]): Record<string, string | undefined> {
    const attrs = attributesOf(token.source);
    if (Object.keys(attrs).some((name) => !names.includes(name))) throw new Odd();
    return attrs;
  }

  private block(token: Token): Node[] {
    const { name } = token;
    switch (name) {
      case "ul":
      case "ol": {
        const { start = "1" } = this.attributes(token, ...(name === "ol" ? ["start"] : []));
        if (!/^\d{1,9}$/.test(start)) throw new Odd();
        const items: Node[] = [];
        while (!this.isEnd(name)) {
          const item = this.tokens[this.at];
          if (item?.kind !== "open" || item.name !== "li") throw new Odd();
          this.attributes(item);
          this.at += 1;
          const content = this.blocks("li");
          items.push(nodes.list_item.create(null, content.length ? content : [paragraph([])]));
        }
        return items.length ? [nodes.list.create({ ordered: name === "ol", start: Number(start) }, items)] : [];
      }
      case "pre": {
        let { lang: info = "" } = this.attributes(token, "lang");
        let next = this.tokens[this.at];
        const hasCode = next?.kind === "open" && next.name === "code";
        if (hasCode) {
          const { class: own = "" } = this.attributes(next, "class");
          const [, language = null] = /^(?:(?:language|lang)-([\w+#.-]+))?$/.exec(own.trim()) ?? [null];
          if (own && !language) throw new Odd();
          info = language ?? info;
          this.at += 1;
        }
        let text = "";
        for (next = this.tokens[this.at]; next?.kind === "text"; next = this.tokens[this.at]) {
          text += decodeEntities(next.source);
          this.at += 1;
        }
        if ((hasCode && !this.isEnd("code")) || !this.isEnd("pre")) throw new Odd();
        text = text.replace(/^\n|\n$/g, "");
        return [nodes.code_block.create({ info }, text ? schema.text(text) : null)];
      }
      case "blockquote": {
        this.attributes(token);
        const content = this.blocks(name);
        return content.length ? [nodes.blockquote.create(null, content)] : [];
      }
      case "hr":
        this.attributes(token);
        return [nodes.horizontal_rule.create()];
      default: {
        this.attributes(token);
        const line: Node[] = [];
        while (!this.isEnd(name, false)) line.push(...this.inline([]));
        const content = trimmed(line);
        if (!content.length) return [];
        return [name === "p" ? paragraph(content) : nodes.heading.create({ level: Number(name[1]) }, content)];
      }
    }
  }

  /** Goes past the end of an element, and the space before it. */
  private isEnd(name: string, hasSpace = true): boolean {
    while (hasSpace && this.tokens[this.at]?.kind === "text" && isSpace(this.tokens[this.at].source)) this.at += 1;
    const token = this.tokens[this.at];
    if (!token) throw new Odd();
    if (token.kind !== "close" || token.name !== name) return false;
    this.at += 1;
    return true;
  }

  private inline(open: readonly Mark[]): Node[] {
    const token = this.tokens[this.at];
    this.at += 1;
    if (!token || token.kind === "blocks" || token.kind === "close") throw new Odd();
    if (token.kind === "text") {
      if (token.source === "<") throw new Odd();
      const text = decodeEntities(token.source.replace(/[ \t\r]*\n[ \t\r\n]*/g, " "));
      return text ? [schema.text(text, open)] : [];
    }
    const { name } = token;
    if (name === "br") {
      this.attributes(token);
      return [nodes.hard_break.create({ form: token.source }, null, open)];
    }
    if (name === "img") {
      const image = imageOf(token.source);
      if (!image) throw new Odd();
      return [image.mark(open)];
    }
    let mark: Mark;
    if (name === "a") {
      const { href, title = null } = this.attributes(token, "href", "title");
      if (href === undefined) throw new Odd();
      mark = marks.link.create({ href, title });
    } else {
      this.attributes(token);
      if (name !== "code" && !isFormat(name)) throw new Odd();
      mark = name === "code" ? marks.code.create() : tagMark(name);
    }
    const inside = mark.addToSet(open);
    const result: Node[] = [];
    while (!this.isEnd(name, false)) result.push(...this.inline(inside));
    // Nothing between them would be lost without a trace.
    if (!result.length) throw new Odd();
    return result;
  }
}

const VOID = new Set(["br", "hr", "img", "input", "source", "wbr"]);

/** Whether each element ends where it should, so that nothing reaches past its cell. */
export function isBalanced(tokens: readonly Token[]): boolean {
  const open: string[] = [];
  for (const { kind, name } of tokens) {
    if (kind === "blocks") return false;
    if (kind === "open" && !VOID.has(name)) open.push(name);
    if (kind === "close" && open.pop() !== name) return false;
  }
  return !open.length;
}

/** Whether a table has something that Markdown's own tables cannot hold. */
export function needsHtml(table: Node): boolean {
  const { caption, cols, more } = table.attrs;
  if (caption !== null || cols || more) return true;
  const first = table.child(0);
  let result = false;
  table.forEach((row, _, index) => {
    const type = index === 0 ? nodes.table_header : nodes.table_cell;
    result ||= Boolean(row.attrs.more || row.attrs.section === "tfoot") || row.childCount !== first.childCount;
    row.forEach((cell, __, column) => {
      const { colspan, rowspan, align, more: own } = cell.attrs;
      const isPlain = cell.type === type && colspan === 1 && rowspan === 1 && !own && isSimple(cell);
      result ||= !isPlain || align !== first.child(column).attrs.align;
    });
  });
  return result;
}

/** A cell with one line of text, or several with breaks between them. */
export const isSimple = (cell: Node) => cell.childCount === 1 && cell.child(0).type === nodes.paragraph;

export const childrenOf = (node: Node) =>
  Array.from({ length: node.childCount }, (_, index) => node.child(index));

/** The section of each row, or nothing if the table is without a head and a foot. */
export function sectionsOf(table: Node): string[] {
  const rows = childrenOf(table);
  const isHead = (row: Node) => row.childCount > 0 && childrenOf(row).every(({ type }) => type.name === "table_header");
  let head = rows.findIndex((row) => !isHead(row));
  if (head < 0) head = rows.length;
  rows.forEach((row, index) => {
    if (row.attrs.section === "thead") head = Math.max(head, index + 1);
  });
  const first = rows.findIndex(({ attrs }) => attrs.section === "tfoot");
  const foot = first < head ? rows.length : first;
  // Browsers end a merged cell where its section ends.
  const isCut = rows.some((row, index) =>
    childrenOf(row).some(({ attrs }) => [head, foot].some((edge) => index < edge && index + (attrs.rowspan as number) > edge)),
  );
  if (isCut || (!head && foot === rows.length)) return rows.map(() => "");
  return rows.map((_, index) => (index < head ? "thead" : index < foot ? "tbody" : "tfoot"));
}
