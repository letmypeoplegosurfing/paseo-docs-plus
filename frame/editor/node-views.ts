import { DOMSerializer, Fragment, type Node } from "prosemirror-model";
import { Selection } from "prosemirror-state";
import type { EditorView, NodeView, NodeViewConstructor } from "prosemirror-view";
import { attributesOf } from "../markdown/entities";
import { parseSummary } from "../markdown/html";
import { CALLOUTS, schema } from "../markdown/schema";
import { h, openMenu, openPopup } from "../../viewer/dom";
import { icon, type IconName } from "../../viewer/icons";
import { calmGroups, diagramTheme, hasOwnTheme } from "./diagram-theme";
import type { Env } from "./env";
import { languageName, languageOf, languages } from "./highlight";
import { isSafe, sanitize, showImage } from "./sanitize";

type GetPosition = () => number | undefined;

const { nodes } = schema;

function setAttributes(view: EditorView, getPosition: GetPosition, attrs: Record<string, unknown>, isSilent = false) {
  const position = getPosition();
  if (position === undefined) return;
  const { tr } = view.state;
  for (const [name, value] of Object.entries(attrs)) tr.setNodeAttribute(position, name, value);
  view.dispatch(isSilent ? tr.setMeta("addToHistory", false) : tr);
}

/** Lets the view handle presses on text, and keeps those on controls away from it. */
const isControl = (event: Event, controls: HTMLElement) => controls.contains(event.target as globalThis.Node);

export const CALLOUT_ICONS: Record<string, IconName> = {
  NOTE: "callout",
  TIP: "tip",
  IMPORTANT: "important",
  WARNING: "warning",
  CAUTION: "caution",
};

/** A window next to a block for text that is not shown on the page. */
export function editText(
  anchor: DOMRect,
  fields: { name: string; label: string; value: string; isLong?: boolean }[],
  onChange: (values: Record<string, string>) => void,
  options: { done: string; onClose?(): void },
): void {
  const before = document.activeElement as HTMLElement | null;
  const values = Object.fromEntries(fields.map(({ name, value }) => [name, value]));
  const inputs = fields.map(({ name, label, value, isLong }) => {
    const input = h(isLong ? "textarea" : "input", {
      class: isLong ? "code-input" : "text-input",
      "aria-label": label,
      placeholder: label,
      spellcheck: "false",
      rows: isLong ? Math.min(14, value.split("\n").length + 1) : undefined,
      oninput: () => {
        values[name] = input.value;
        onChange({ ...values });
      },
    }) as HTMLInputElement | HTMLTextAreaElement;
    input.value = value;
    return h("label", {}, h("span", {}, label), input);
  });
  const box = h(
    "div",
    {
      class: "edit-box",
      onkeydown: (event: KeyboardEvent) => {
        if (event.isComposing) return;
        event.stopPropagation();
        const isEnd = event.key === "Enter" && (event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement);
        if (event.key !== "Escape" && !isEnd) return;
        event.preventDefault();
        popup.close();
      },
    },
    ...inputs,
    h("button", { class: "primary", onclick: () => popup.close() }, options.done),
  );
  const popup = openPopup(box, anchor, {
    onClose: () => {
      before?.focus();
      options.onClose?.();
    },
  });
  box.querySelector<HTMLInputElement>("input, textarea")?.focus({ preventScroll: true });
}

/** Draws single line breaks as the spaces that Markdown reads them as. */
export const breakAsSpace = () => h("span", { "data-soft-break": "" }, " ");

export function nodeViews(env: Env): Record<string, NodeViewConstructor> {
  return {
    list_item: (node, view, getPosition) => itemView(node, view, getPosition, env),
    toggle: (node, view, getPosition) => toggleView(node, view, getPosition, env),
    callout: (node, view, getPosition) => calloutView(node, view, getPosition, env),
    code_block: (node, view, getPosition) => new CodeView(node, view, getPosition, env),
    math_block: (node, view, getPosition) => new MathView(node, view, getPosition, env, true),
    math_inline: (node, view, getPosition) => new MathView(node, view, getPosition, env, false),
    html_block: (node, view, getPosition) => new SourceView(node, view, getPosition, env, drawHtml),
    definition: (node, view, getPosition) => new SourceView(node, view, getPosition, env, drawText),
    front_matter: (node, view, getPosition) => new SourceView(node, view, getPosition, env, drawText),
    table: tableView,
    table_header: cellView,
    table_cell: cellView,
    image: (node, view, getPosition) => new ImageView(node, view, getPosition, env),
    footnote: footnoteView,
    footnote_reference: (node) => {
      const dom = h("sup", { class: "footnote-reference", "data-label": node.attrs.label }, `${node.attrs.label}`);
      return { dom };
    },
    html_inline: (node) => ({
      dom: h("span", { class: "html-inline", title: node.attrs.value, contenteditable: "false" }),
    }),
    ...(env.hasLineBreaks ? {} : { soft_break: (node: Node) => ({ dom: node.attrs.isInRow ? h("span", { "data-soft-break": "row" }, " ") : breakAsSpace() }) }),
  };
}

function itemView(node: Node, view: EditorView, getPosition: GetPosition, env: Env): NodeView {
  const isTask = (item: Node) => item.attrs.checked !== null;
  if (!isTask(node)) {
    const dom = h("li");
    return { dom, contentDOM: dom, update: (next) => next.type === nodes.list_item && !isTask(next) };
  }
  const box = h("input", { type: "checkbox", "aria-label": env.t("todo") });
  const controls = h("span", { class: "task-box", contenteditable: "false" }, box);
  const contentDOM = h("div", { class: "task-text" });
  const dom = h("li", { class: "task" }, controls, contentDOM);
  box.addEventListener("change", () => setAttributes(view, getPosition, { checked: box.checked }));
  const show = (item: Node) => {
    box.checked = item.attrs.checked === true;
    box.disabled = !view.editable && !view.dom.classList.contains("selecting");
    dom.classList.toggle("checked", box.checked);
  };
  show(node);
  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== nodes.list_item || !isTask(next)) return false;
      show(next);
      return true;
    },
    stopEvent: (event) => isControl(event, controls),
    ignoreMutation: (record) => record.type !== "selection" && !contentDOM.contains(record.target),
  };
}

function toggleView(node: Node, view: EditorView, getPosition: GetPosition, env: Env): NodeView {
  const button = h("button", { class: "toggle-button", contenteditable: "false", tabindex: -1, "aria-label": env.t("toggle") });
  const contentDOM = h("div", { class: "toggle-content" });
  const dom = h("div", { class: "toggle" }, button, contentDOM);
  let current = node;
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", () => setAttributes(view, getPosition, { open: !current.attrs.open }, true));
  const show = () => {
    dom.classList.toggle("open", current.attrs.open as boolean);
    button.setAttribute("aria-expanded", String(current.attrs.open));
  };
  show();
  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== nodes.toggle) return false;
      current = next;
      show();
      return true;
    },
    stopEvent: (event) => isControl(event, button),
    ignoreMutation: (record) => record.type !== "selection" && !contentDOM.contains(record.target),
  };
}

function calloutView(node: Node, view: EditorView, getPosition: GetPosition, env: Env): NodeView {
  const button = h("button", { class: "callout-icon", contenteditable: "false", tabindex: -1 });
  const contentDOM = h("div", { class: "callout-body" });
  const dom = h("div", { class: "callout" }, button, contentDOM);
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", () => {
    if (!view.editable) return;
    openMenu(
      CALLOUTS.map((kind) => ({
        id: kind,
        icon: CALLOUT_ICONS[kind],
        label: env.t(`callout${kind}`),
        run: () => setAttributes(view, getPosition, { kind }),
      })),
      button.getBoundingClientRect(),
    );
  });
  const show = (callout: Node) => {
    const kind = callout.attrs.kind as string;
    dom.dataset.kind = kind;
    button.replaceChildren(icon(CALLOUT_ICONS[kind] ?? CALLOUT_ICONS.NOTE));
    button.setAttribute("aria-label", env.t(`callout${kind}`));
    button.title = env.t(`callout${kind}`);
  };
  show(node);
  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== nodes.callout) return false;
      show(next);
      return true;
    },
    stopEvent: (event) => isControl(event, button),
    ignoreMutation: (record) => record.type !== "selection" && !contentDOM.contains(record.target),
  };
}

function footnoteView(node: Node): NodeView {
  const label = h("span", { class: "footnote-label", contenteditable: "false" }, `${node.attrs.label}.`);
  const contentDOM = h("div", { class: "footnote-text" });
  const dom = h("div", { class: "footnote", "data-label": node.attrs.label }, label, contentDOM);
  return {
    dom,
    contentDOM,
    update: (next) => next.type === nodes.footnote && next.attrs.label === node.attrs.label,
    ignoreMutation: (record) => record.type !== "selection" && !contentDOM.contains(record.target),
  };
}

/** Sets what a table, a cell or an image says about its look in HTML. */
function setLook(element: HTMLElement, more: string): void {
  for (const [name, value] of Object.entries(attributesOf(more))) if (name !== "style") element.setAttribute(name, value);
}

function tableView(node: Node): NodeView {
  const contentDOM = h("tbody");
  const dom = h("table");
  const show = ({ attrs }: Node) => {
    const cols = (attrs.cols as string[] | null)?.map((width) => {
      const col = h("col");
      if (width && !width.startsWith(" ")) col.style.width = /^\d+$/.test(width) ? `${width}px` : width;
      return col;
    });
    const caption = attrs.caption ? h("caption", { contenteditable: "false" }) : null;
    caption?.append(DOMSerializer.fromSchema(schema).serializeFragment(Fragment.from(parseSummary(attrs.caption as string))));
    dom.replaceChildren(...(caption ? [caption] : []), ...(cols ? [h("colgroup", {}, ...cols)] : []), contentDOM);
  };
  setLook(dom, node.attrs.more as string);
  show(node);
  let current = node;
  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== nodes.table || next.attrs.more !== current.attrs.more) return false;
      if (next.attrs.caption !== current.attrs.caption || next.attrs.cols !== current.attrs.cols) show(next);
      current = next;
      return true;
    },
    ignoreMutation: (record) => record.type !== "selection" && !contentDOM.contains(record.target),
  };
}

function cellView(node: Node): NodeView {
  const dom = h(node.type === nodes.table_header ? "th" : "td");
  const { colspan, rowspan, align, more } = node.attrs as { colspan: number; rowspan: number; align: string | null; more: string };
  setLook(dom, more);
  dom.colSpan = colspan;
  dom.rowSpan = rowspan;
  if (align) dom.style.textAlign = align;
  return { dom, contentDOM: dom, update: (next) => next.hasMarkup(node.type, { ...node.attrs, id: next.attrs.id }) };
}

let diagrams = 0;
/** Smaller than this part of its own size, the text of a diagram is hard to read. It scrolls instead. */
const LEAST_SCALE = 0.7;

function diagramOf(source: string): SVGSVGElement | null {
  const svg = new DOMParser().parseFromString(source, "text/html").querySelector("svg");
  if (!svg) return null;
  const { width } = svg.viewBox.baseVal;
  svg.setAttribute("width", String(width));
  svg.removeAttribute("height");
  svg.style.maxWidth = "100%";
  svg.style.minWidth = `${Math.round(width * LEAST_SCALE)}px`;
  for (const link of svg.querySelectorAll("a")) {
    const address = link.getAttribute("xlink:href") ?? link.getAttribute("href") ?? "";
    link.removeAttribute("xlink:href");
    link.removeAttribute("target");
    if (address && isSafe(address)) link.setAttribute("href", address);
    else link.removeAttribute("href");
  }
  return svg;
}

/** Opens a link of a diagram outside of the frame. */
function openLink(event: MouseEvent, env: Env): boolean {
  const link = (event.target as Element).closest("a[href]");
  if (link) {
    event.preventDefault();
    env.open(link.getAttribute("href") ?? "");
  }
  return link !== null;
}

/** Shows a diagram in its own size over the whole page. */
function enlarge(svg: SVGSVGElement, env: Env): void {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.style.maxWidth = "none";
  copy.style.minWidth = "0";
  const before = document.activeElement as HTMLElement | null;
  const close = () => {
    box.remove();
    window.removeEventListener("keydown", onKey, true);
    before?.focus({ preventScroll: true });
  };
  const onKey = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape") close();
  };
  const button = h("button", { "aria-label": env.t("close"), title: env.t("close"), onclick: close }, icon("close"));
  const box = h("div", { class: "enlarged", role: "dialog", "aria-modal": "true" }, h("div", { onclick: (event: MouseEvent) => openLink(event, env) }, copy), button);
  window.addEventListener("keydown", onKey, true);
  document.body.append(box);
  button.focus();
}

class CodeView implements NodeView {
  readonly dom: HTMLElement;
  readonly contentDOM: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly picture = h("div", { class: "diagram", contenteditable: "false" });
  private readonly language: HTMLButtonElement;
  private drawn = "";
  private timer = 0;

  constructor(
    private node: Node,
    private readonly view: EditorView,
    private readonly getPosition: GetPosition,
    private readonly env: Env,
  ) {
    this.contentDOM = h("code", { spellcheck: "false" });
    this.language = h("button", {
      class: "code-language",
      tabindex: -1,
      onclick: () => this.chooseLanguage(),
    });
    const copy = h(
      "button",
      {
        tabindex: -1,
        onclick: () => {
          copyText(this.node.textContent);
          copy.textContent = env.t("copied");
          setTimeout(() => (copy.textContent = env.t("copy")), 1500);
        },
      },
      env.t("copy"),
    );
    const larger = h("button", { class: "enlarge", tabindex: -1, title: env.t("enlarge"), "aria-label": env.t("enlarge") }, icon("enlarge"));
    larger.addEventListener("click", () => {
      const svg = this.picture.querySelector("svg");
      if (svg) enlarge(svg, env);
    });
    this.bar = h("div", { class: "code-bar", contenteditable: "false" }, this.language, h("span", {}, larger, copy));
    this.bar.addEventListener("mousedown", (event) => event.preventDefault());
    this.dom = h("div", { class: "code-block" }, this.bar, h("pre", {}, this.contentDOM), this.picture);
    // Pressing the picture shows its code.
    this.picture.addEventListener("click", (event) => {
      if (!openLink(event, env)) this.focus();
    });
    window.addEventListener("scheme", this.show);
    this.show();
  }

  private focus(): void {
    const position = this.getPosition();
    if (position === undefined || !this.view.editable) return;
    this.view.focus();
    const { tr } = this.view.state;
    this.view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(position + 1))));
  }

  private chooseLanguage(): void {
    if (!this.view.editable) return;
    const choose = (info: string) => () => {
      setAttributes(this.view, this.getPosition, { info });
      this.view.focus();
    };
    const current = languageOf(this.node.attrs.info as string);
    openMenu(
      [
        { id: "", label: this.env.t("plainText"), run: choose("") },
        ...languages().map(({ id, name, words }) => ({ id, label: name, words, isOn: id === current, run: choose(id) })),
      ],
      this.language.getBoundingClientRect(),
      { search: this.env.t("language") },
    );
  }

  private readonly show = (): void => {
    const info = this.node.attrs.info as string;
    this.language.textContent = languageName(info) || this.env.t("plainText");
    const isDiagram = languageOf(info) === "mermaid";
    this.dom.classList.toggle("has-diagram", isDiagram);
    clearTimeout(this.timer);
    if (isDiagram) this.timer = window.setTimeout(() => void this.draw(), this.drawn ? 400 : 0);
    else {
      this.picture.replaceChildren();
      this.drawn = "";
    }
  };

  private async draw(): Promise<void> {
    const text = this.node.textContent;
    const background = getComputedStyle(document.body).backgroundColor;
    const key = `${text}${this.env.isDark}${background}`;
    if (key === this.drawn) return;
    this.drawn = key;
    if (!text.trim()) return this.picture.replaceChildren(h("span", { class: "muted" }, this.env.t("emptyDiagram")));
    // Mermaid measures its labels here, so the font and the width have to be those of the page.
    const room = h("div", { class: "diagram-room" });
    try {
      const mermaid = await this.env.library("diagrams");
      const width = Math.max(640, this.dom.clientWidth - 32);
      const isOwn = hasOwnTheme(text);
      const { isDark } = this.env;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        ...(isOwn
          ? { theme: isDark ? "dark" : "default" }
          : diagramTheme(isDark, background)),
        fontFamily: getComputedStyle(this.view.dom).fontFamily,
        gantt: { useWidth: width },
        // Without this, the drawing of an error stays in the page.
        suppressErrorRendering: true,
      });
      room.style.width = `${width}px`;
      document.body.append(room);
      const { svg } = await mermaid.render(`diagram-${(diagrams += 1)}`, text, room);
      if (key !== this.drawn) return;
      const image = diagramOf(svg);
      if (image && !isOwn) {
        calmGroups(image, isDark);
        image.classList.add("in-page-colors");
      }
      if (image) this.picture.replaceChildren(image);
      this.dom.classList.remove("failed");
    } catch (error) {
      if (key !== this.drawn) return;
      this.dom.classList.add("failed");
      // With the line that is wrong, and a mark below it.
      const reason = String((error as Error).message ?? error).split("\n").slice(0, 4).join("\n");
      this.picture.replaceChildren(h("pre", { class: "problem" }, reason));
    } finally {
      room.remove();
    }
  }

  update(node: Node): boolean {
    if (node.type !== nodes.code_block) return false;
    this.node = node;
    this.show();
    return true;
  }

  stopEvent(event: Event): boolean {
    return isControl(event, this.bar) || isControl(event, this.picture);
  }

  ignoreMutation(record: { type: string; target: globalThis.Node }): boolean {
    return record.type !== "selection" && !this.contentDOM.contains(record.target);
  }

  destroy(): void {
    clearTimeout(this.timer);
    window.removeEventListener("scheme", this.show);
  }
}

/** Works without the permission for the clipboard, which a sandboxed frame does not have. */
export function copyText(text: string): void {
  const onCopy = (event: ClipboardEvent) => {
    event.stopImmediatePropagation();
    event.preventDefault();
    event.clipboardData?.setData("text/plain", text);
  };
  window.addEventListener("copy", onCopy, true);
  document.execCommand("copy");
  window.removeEventListener("copy", onCopy, true);
}

class MathView implements NodeView {
  readonly dom: HTMLElement;
  private isOpen = false;

  constructor(
    private node: Node,
    private readonly view: EditorView,
    private readonly getPosition: GetPosition,
    private readonly env: Env,
    private readonly isBlock: boolean,
  ) {
    this.dom = h(isBlock ? "div" : "span", { class: isBlock ? "math-block" : "math-inline", contenteditable: "false" });
    this.dom.addEventListener("click", () => this.edit());
    void this.draw();
  }

  edit(): void {
    if (this.isOpen || !this.view.dom.isConnected) return;
    this.isOpen = true;
    editText(
      this.dom.getBoundingClientRect(),
      [{ name: "value", label: this.env.t("formula"), value: this.node.attrs.value as string, isLong: true }],
      ({ value }) => setAttributes(this.view, this.getPosition, { value: this.isBlock ? value : value.replace(/\s*\n\s*/g, " ") }),
      { done: this.env.t("done"), onClose: () => (this.isOpen = false) },
    );
  }

  private async draw(): Promise<void> {
    const value = this.node.attrs.value as string;
    if (!value.trim()) {
      this.dom.replaceChildren(h("span", { class: "muted" }, this.env.t("emptyFormula")));
      return;
    }
    if (!this.dom.hasChildNodes()) this.dom.textContent = value;
    try {
      const katex = await this.env.library("math");
      if (value !== this.node.attrs.value) return;
      const target = h("span");
      katex.render(value, target, { displayMode: this.isBlock, throwOnError: true, strict: "ignore", trust: false });
      this.dom.replaceChildren(target);
    } catch (error) {
      if (value !== this.node.attrs.value) return;
      const text = h("code", { class: "problem", title: (error as Error).message }, value);
      this.dom.replaceChildren(text);
    }
  }

  update(node: Node): boolean {
    if (node.type !== this.node.type) return false;
    const isSame = node.attrs.value === this.node.attrs.value;
    this.node = node;
    if (!isSame) void this.draw();
    return true;
  }

  selectNode(): void {
    this.dom.classList.add("selected");
  }

  deselectNode(): void {
    this.dom.classList.remove("selected");
  }

  ignoreMutation(): boolean {
    return true;
  }
}

type Draw = (dom: HTMLElement, value: string, env: Env) => void;

const drawText: Draw = (dom, value) => dom.replaceChildren(h("pre", {}, value));
const drawHtml: Draw = (dom, value, env) => {
  const content = sanitize(value, env);
  const isVisible = content.textContent?.trim() || content.querySelector("img, hr, table");
  if (isVisible) dom.replaceChildren(content);
  // Comments, and tags that only make sense together with others.
  else dom.replaceChildren(h("pre", { class: "muted" }, value));
};

/** A block that shows something else than its source, which a window next to it changes. */
class SourceView implements NodeView {
  readonly dom: HTMLElement;
  private readonly body = h("div");
  private isOpen = false;

  constructor(
    private node: Node,
    private readonly view: EditorView,
    private readonly getPosition: GetPosition,
    private readonly env: Env,
    private readonly draw: Draw,
  ) {
    const button = h(
      "button",
      { class: "source-button", tabindex: -1, onclick: () => this.edit() },
      env.t("editSource"),
    );
    button.addEventListener("mousedown", (event) => event.preventDefault());
    const name = node.type.name.replace("_", "-");
    this.dom = h("div", { class: `source-block ${name}`, contenteditable: "false" }, this.body, button);
    if (node.type !== nodes.html_block) this.body.addEventListener("click", () => this.edit());
    window.addEventListener("scheme", this.onScheme);
    draw(this.body, node.attrs.value as string, env);
  }

  /** Authors can give other images for dark pages. */
  private readonly onScheme = () => {
    const value = this.node.attrs.value as string;
    if (value.includes("prefers-color-scheme")) this.draw(this.body, value, this.env);
  };

  destroy(): void {
    window.removeEventListener("scheme", this.onScheme);
  }

  edit(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    editText(
      this.dom.getBoundingClientRect(),
      [{ name: "value", label: this.env.t("source"), value: this.node.attrs.value as string, isLong: true }],
      (values) => setAttributes(this.view, this.getPosition, values),
      { done: this.env.t("done"), onClose: () => (this.isOpen = false) },
    );
  }

  update(node: Node): boolean {
    if (node.type !== this.node.type) return false;
    if (node.attrs.value !== this.node.attrs.value) this.draw(this.body, node.attrs.value as string, this.env);
    this.node = node;
    return true;
  }

  stopEvent(event: Event): boolean {
    return event.type === "click";
  }

  ignoreMutation(): boolean {
    return true;
  }
}

class ImageView implements NodeView {
  readonly dom = h("span", { class: "image", contenteditable: "false" });

  constructor(
    private node: Node,
    private readonly view: EditorView,
    private readonly getPosition: GetPosition,
    private readonly env: Env,
  ) {
    this.draw();
  }

  private draw(): void {
    const { src, alt, title } = this.node.attrs as { src: string; alt: string; title: string | null };
    const image = h("img", { alt, title: title ?? undefined, draggable: "false" });
    const edit = h("button", { class: "source-button", tabindex: -1, onclick: () => this.edit() }, this.env.t("editImage"));
    edit.addEventListener("mousedown", (event) => event.preventDefault());
    image.addEventListener("load", () => this.dom.classList.toggle("is-small", image.width < 120 || image.height < 40));
    setLook(image, this.node.attrs.more as string);
    this.dom.classList.remove("is-small");
    this.dom.replaceChildren(image, edit);
    showImage(image, src, this.env);
  }

  edit(): void {
    const { src, alt } = this.node.attrs as { src: string; alt: string };
    editText(
      this.dom.getBoundingClientRect(),
      [
        { name: "src", label: this.env.t("address"), value: src },
        { name: "alt", label: this.env.t("imageText"), value: alt },
      ],
      (values) => {
        const isNew = values.src !== this.node.attrs.src;
        setAttributes(this.view, this.getPosition, { ...values, ...(isNew ? { reference: null } : {}) });
      },
      { done: this.env.t("done") },
    );
  }

  update(node: Node): boolean {
    if (node.type !== nodes.image) return false;
    const isSame = node.sameMarkup(this.node);
    this.node = node;
    if (!isSame) this.draw();
    return true;
  }

  selectNode(): void {
    this.dom.classList.add("selected");
  }

  deselectNode(): void {
    this.dom.classList.remove("selected");
  }

  stopEvent(event: Event): boolean {
    return event.target instanceof HTMLButtonElement;
  }

  ignoreMutation(): boolean {
    return true;
  }
}
