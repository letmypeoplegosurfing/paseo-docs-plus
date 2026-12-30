import { type Attrs, type DOMOutputSpec, type MarkSpec, type NodeSpec, Schema } from "prosemirror-model";
import { tableNodes } from "prosemirror-tables";
import { asHtml, isMore, wordsOf } from "./entities";

/** Points to the source a block was read from. See `Origins`. */
const id = { id: { default: null } };

/** HTML attributes that Markdown has no form for, such as ` width="50%"`. */
const more = {
  default: "",
  getFromDOM: (dom: HTMLElement) => dataOf("more")(dom).more ?? "",
  setDOMAttr(value: unknown, attrs: Record<string, unknown>) {
    if (value) attrs["data-more"] = value;
  },
};
const dataOf = (...names: string[]) => (dom: string | HTMLElement) => {
  const data = (dom as HTMLElement).dataset;
  const known = names.filter((name) => data[name] !== undefined && (name !== "more" || isMore(data[name])));
  return Object.fromEntries(known.map((name) => [name, data[name]]));
};
const asData = (attrs: Attrs, ...names: string[]) =>
  Object.fromEntries(names.flatMap((name) => (attrs[name] ? [[`data-${name}`, attrs[name] as string]] : [])));

const tables = tableNodes({
  tableGroup: "block",
  cellContent: "cell+",
  cellAttributes: {
    id: { default: null },
    more,
    align: {
      default: null,
      getFromDOM: (cell) => /^(left|center|right)$/.exec(cell.style.textAlign || (cell.getAttribute("align") ?? ""))?.[0] ?? null,
      setDOMAttr(value, attrs) {
        if (value) attrs.style = `text-align: ${value}`;
      },
    },
  },
});

const heading = (level: number) => ({ tag: `h${level}`, attrs: { level } });

const nodes: Record<string, NodeSpec> = {
  /** `tail` is what follows the last block in the file. */
  doc: { content: "block+", attrs: { tail: { default: "" } } },
  paragraph: {
    group: "block cell",
    content: "inline*",
    attrs: id,
    parseDOM: [{ tag: "p" }],
    toDOM: () => ["p", 0],
  },
  heading: {
    group: "block cell",
    content: "inline*",
    attrs: { ...id, level: { default: 1 } },
    defining: true,
    parseDOM: [1, 2, 3, 4, 5, 6].map(heading),
    toDOM: (node) => [`h${node.attrs.level}`, 0],
  },
  blockquote: {
    group: "block cell",
    content: "block+",
    attrs: id,
    defining: true,
    parseDOM: [{ tag: "blockquote" }],
    toDOM: () => ["blockquote", 0],
  },
  callout: {
    group: "block cell",
    content: "block+",
    attrs: { ...id, kind: { default: "NOTE" } },
    defining: true,
    parseDOM: [
      {
        tag: "div[data-callout]",
        contentElement: (dom) => (dom as HTMLElement).querySelector(".callout-body") ?? (dom as HTMLElement),
        getAttrs: (dom) => ({ kind: (dom as HTMLElement).dataset.callout }),
      },
    ],
    toDOM: (node) => ["div", { "data-callout": node.attrs.kind }, ["div", { class: "callout-body" }, 0]],
  },
  toggle: {
    group: "block cell",
    content: "toggle_title block+",
    attrs: { ...id, open: { default: false } },
    defining: true,
    parseDOM: [{ tag: "details" }],
    toDOM: () => ["details", { open: "" }, 0],
  },
  toggle_title: {
    content: "inline*",
    defining: true,
    parseDOM: [{ tag: "summary" }],
    toDOM: () => ["summary", 0],
  },
  list: {
    group: "block cell",
    content: "list_item+",
    attrs: { ...id, ordered: { default: false }, start: { default: 1 } },
    parseDOM: [
      { tag: "ul", attrs: { ordered: false } },
      {
        tag: "ol",
        getAttrs: (dom) => ({ ordered: true, start: Number((dom as HTMLElement).getAttribute("start") ?? 1) }),
      },
    ],
    toDOM: (node) =>
      node.attrs.ordered
        ? ["ol", node.attrs.start === 1 ? {} : { start: node.attrs.start }, 0]
        : ["ul", 0],
  },
  list_item: {
    content: "block+",
    attrs: { ...id, checked: { default: null } },
    defining: true,
    parseDOM: [
      {
        tag: "li",
        getAttrs(dom) {
          const box = (dom as HTMLElement).querySelector<HTMLInputElement>(
            ":scope > input[type=checkbox], :scope > p:first-child > input[type=checkbox], :scope > label > input[type=checkbox]",
          );
          const state = (dom as HTMLElement).dataset.checked;
          if (state) return { checked: state === "true" };
          return { checked: box ? box.checked || box.hasAttribute("checked") : null };
        },
      },
    ],
    toDOM: (node) => ["li", node.attrs.checked === null ? {} : { "data-checked": String(node.attrs.checked) }, 0],
  },
  code_block: {
    group: "block cell",
    content: "text*",
    marks: "",
    code: true,
    defining: true,
    attrs: { ...id, info: { default: "" } },
    parseDOM: [
      {
        tag: "pre",
        preserveWhitespace: "full",
        getAttrs(dom) {
          const element = dom as HTMLElement;
          const name = /(?:language|lang)-([\w+#-]+)/.exec(
            `${element.className} ${element.querySelector("code")?.className ?? ""}`,
          );
          return { info: element.dataset.info ?? name?.[1] ?? "" };
        },
      },
    ],
    toDOM: (node) => ["pre", { "data-info": node.attrs.info }, ["code", 0]],
  },
  horizontal_rule: {
    group: "block cell",
    attrs: id,
    parseDOM: [{ tag: "hr" }],
    toDOM: () => ["hr"],
  },
  /** Without a fence, it stands between lines of $$. */
  math_block: atom("math-block", { value: "", fence: "" }, "block cell"),
  /** HTML that is shown as it would look, without its scripts. */
  html_block: atom("html-block", { value: "" }, "block cell"),
  front_matter: atom("front-matter", { value: "" }),
  /** The target of a link by reference. */
  definition: atom("definition", { value: "" }),
  footnote: {
    group: "block",
    content: "block+",
    attrs: { ...id, label: {} },
    defining: true,
    parseDOM: [{ tag: "div[data-footnote]", getAttrs: (dom) => ({ label: (dom as HTMLElement).dataset.footnote }) }],
    toDOM: (node) => ["div", { "data-footnote": node.attrs.label }, 0],
  },
  ...tables,
  table_row: {
    ...tables.table_row,
    /** `section` is "thead" for a head that is not all headers, and "tfoot". */
    attrs: { ...id, section: { default: null }, more: { default: "" } },
    parseDOM: [{ tag: "tr", getAttrs: dataOf("section", "more") }],
    toDOM: ({ attrs }) => ["tr", asData(attrs, "section", "more"), 0],
  },
  table: {
    ...tables.table,
    attrs: {
      ...id,
      /** "html" if somebody chose the headers and sides of its cells one by one. */
      form: { default: null },
      /** HTML of its text, and the attributes of its <col> elements. */
      caption: { default: null },
      cols: { default: null },
      more: { default: "" },
    },
    parseDOM: [
      {
        tag: "table",
        getAttrs: (dom) => {
          const table = dom as HTMLElement;
          const [, ...others] = table.querySelectorAll("tr");
          const isOwn = others.some((row) => row.querySelector("th"));
          const { cols, ...data } = dataOf("form", "caption", "more", "cols")(table);
          const caption = table.querySelector("caption")?.textContent?.trim();
          return {
            ...(isOwn ? { form: "html" } : {}),
            ...(caption ? { caption: asHtml(caption) } : {}),
            ...(cols ? { cols: JSON.parse(cols) as string[] } : {}),
            ...data,
          };
        },
      },
      { tag: "caption", ignore: true },
    ],
    toDOM: ({ attrs }) => {
      const cols = attrs.cols && JSON.stringify(attrs.cols);
      const data = asData({ ...attrs, cols }, "form", "caption", "more", "cols");
      const body: DOMOutputSpec = ["tbody", 0];
      return attrs.caption ? ["table", data, ["caption", wordsOf(attrs.caption as string)], body] : ["table", data, body];
    },
  },

  text: { group: "inline" },
  hard_break: {
    group: "inline",
    inline: true,
    selectable: false,
    attrs: { form: { default: "\\" } },
    parseDOM: [{ tag: "br" }],
    toDOM: () => ["br"],
    leafText: () => "\n",
  },
  /**
   * A line break in the source without a mark of its own. Markdown makes a space of it, but it shows
   * as a line break unless the user turns that off. Between pictures it is always a space, because
   * badges stand in a row.
   */
  soft_break: {
    group: "inline",
    inline: true,
    selectable: false,
    attrs: { isInRow: { default: false } },
    // Before the rule for other breaks.
    parseDOM: [
      { tag: "br[data-soft-break]", priority: 60 },
      { tag: "span[data-soft-break]", getAttrs: (span) => ({ isInRow: span.dataset.softBreak === "row" }) },
    ],
    toDOM: ({ attrs }) => (attrs.isInRow ? ["span", { "data-soft-break": "row" }, " "] : ["br", { "data-soft-break": "" }]),
    leafText: () => " ",
  },
  image: {
    group: "inline",
    inline: true,
    draggable: true,
    attrs: {
      src: {},
      alt: { default: "" },
      title: { default: null },
      reference: { default: null },
      /** Its size and side in HTML, and the tag as the author wrote it. */
      more: { default: "" },
      form: { default: null },
    },
    parseDOM: [
      {
        tag: "img[src]",
        getAttrs: (dom) => ({
          src: (dom as HTMLElement).dataset.src ?? (dom as HTMLElement).getAttribute("src"),
          alt: (dom as HTMLElement).getAttribute("alt") ?? "",
          title: (dom as HTMLElement).getAttribute("title"),
          ...dataOf("more")(dom as HTMLElement),
        }),
      },
    ],
    toDOM: ({ attrs }) => ["img", { src: attrs.src, alt: attrs.alt, title: attrs.title, ...asData(attrs, "more") }],
  },
  math_inline: inlineAtom("math", { value: "", dollars: "$" }),
  footnote_reference: inlineAtom("footnote-ref", { label: "" }),
  /** A tag or anything else that has no form of its own here. */
  html_inline: inlineAtom("html", { value: "" }),
};

function atom(name: string, values: Record<string, string>, group = "block"): NodeSpec {
  const names = Object.keys(values);
  return {
    group,
    atom: true,
    attrs: { ...id, ...Object.fromEntries(names.map((key) => [key, { default: values[key] }])) },
    ...domOf("div", name, names),
  };
}

function inlineAtom(name: string, values: Record<string, string>): NodeSpec {
  const names = Object.keys(values);
  return {
    group: "inline",
    inline: true,
    atom: true,
    attrs: Object.fromEntries(names.map((key) => [key, { default: values[key] }])),
    ...domOf("span", name, names),
  };
}

function domOf(tag: string, name: string, names: string[]): Pick<NodeSpec, "parseDOM" | "toDOM"> {
  return {
    parseDOM: [
      {
        tag: `${tag}[data-${name}]`,
        getAttrs: (dom) => JSON.parse((dom as HTMLElement).getAttribute(`data-${name}`) ?? "{}") as Attrs,
      },
    ],
    toDOM: (node): DOMOutputSpec => [
      tag,
      { [`data-${name}`]: JSON.stringify(Object.fromEntries(names.map((key) => [key, node.attrs[key]]))) },
      String(node.attrs[names[0]]),
    ],
  };
}

/** `form` keeps how the author wrote it. "html" is for places where asterisks do not work. */
function emphasis(tag: string, form: string, parseDOM: MarkSpec["parseDOM"]): MarkSpec {
  return { attrs: { form: { default: form } }, parseDOM, toDOM: () => [tag, 0] };
}

const marks: Record<string, MarkSpec> = {
  link: {
    attrs: {
      href: {},
      title: { default: null },
      /** The label of its definition, and how it is written: full, collapsed or shortcut. */
      reference: { default: null },
      /** Written as the address alone: "angle" with brackets, "bare" without. */
      auto: { default: null },
    },
    inclusive: false,
    parseDOM: [
      {
        tag: "a[href]",
        getAttrs: (dom) => ({
          href: (dom as HTMLElement).getAttribute("href"),
          title: (dom as HTMLElement).getAttribute("title"),
        }),
      },
    ],
    toDOM: ({ attrs }) => ["a", { href: attrs.href, title: attrs.title }, 0],
  },
  strong: emphasis("strong", "*", [
    // Google Docs wraps everything it copies into a <b> that is not bold.
    {
      tag: "b",
      getAttrs: (dom) => ((dom as HTMLElement).style.fontWeight === "normal" ? false : null),
    },
    { tag: "strong" },
    {
      style: "font-weight",
      getAttrs: (value) => (/^(bold(er)?|[6-9]\d\d)$/.test(value) ? null : false),
    },
  ]),
  em: emphasis("em", "*", [{ tag: "i" }, { tag: "em" }, { style: "font-style=italic" }]),
  strike: emphasis("s", "~~", [
    { tag: "s" },
    { tag: "del" },
    { tag: "strike" },
    { style: "text-decoration=line-through" },
  ]),
  /** Simple HTML around text, such as <kbd> and <u>. */
  tag: {
    attrs: { name: {} },
    excludes: "",
    parseDOM: ["u", "kbd", "mark", "sub", "sup", "ins", "small"].map((name) => ({ tag: name, attrs: { name } })),
    toDOM: ({ attrs }) => [attrs.name, 0],
  },
  code: {
    code: true,
    parseDOM: [{ tag: "code" }],
    toDOM: () => ["code", { spellcheck: "false" }, 0],
  },
};

export const schema = new Schema({ nodes, marks });

export const CALLOUTS = ["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"] as const;
export const INLINE_TAGS = ["u", "kbd", "mark", "sub", "sup", "ins", "small"];
