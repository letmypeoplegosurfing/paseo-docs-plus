import { toggleMark } from "prosemirror-commands";
import type { Mark, MarkType } from "prosemirror-model";
import { type Command, type EditorState, NodeSelection, Plugin, TextSelection } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";
import type { EditorView } from "prosemirror-view";
import { addressOf } from "../markdown/links";
import { schema } from "../markdown/schema";
import { blockItems } from "./block-menu";
import { BlockSelection } from "./block-selection";
import { copyText } from "./node-views";
import { h, isMac, isTouch, openMenu, openPopup } from "../../viewer/dom";
import { icon, type IconName } from "../../viewer/icons";
import type { Env } from "./env";
import { currentKind, kindItems } from "./kinds";
import { cellPlace, tableItems } from "./table";

const { marks, nodes } = schema;
const MOD = isMac ? "⌘" : "Ctrl+";
const SHIFT = isMac ? "⇧" : "Shift+";

/** Adds a scheme to what people type as an address, unless it leads to a file or a heading. */
export function toAddress(text: string): string {
  const address = text.trim();
  if (/^[a-z][a-z\d+.-]*:|^[#./]/i.test(address)) return address;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(address)) return `mailto:${address}`;
  if (addressOf(address)) return addressOf(address) ?? address;
  const isHost = /^[^\s/]+\.[a-z]{2,}(?:[/?#:]|$)/i.test(address);
  // notes.md is a file, not a host in Moldova.
  return isHost && !/^[^/?#]+\.(?:md|mdx|txt|markdown)(?:$|#)/i.test(address) ? `https://${address}` : address;
}

/** The whole link around a position. */
export function linkAt(state: EditorState, position: number): { from: number; to: number; mark: Mark } | null {
  const $position = state.doc.resolve(position);
  const { parent, parentOffset } = $position;
  if (!parent.isTextblock) return null;
  let found: { from: number; to: number; mark: Mark } | null = null;
  let current: { from: number; to: number; mark: Mark } | null = null;
  parent.forEach((node, offset) => {
    const mark = marks.link.isInSet(node.marks);
    const end = offset + node.nodeSize;
    if (mark && current && mark.eq(current.mark) && current.to === offset) current.to = end;
    else current = mark ? { from: offset, to: end, mark } : null;
    if (current && current.from <= parentOffset && parentOffset <= end) found = current;
  });
  if (!found) return null;
  const { from, to, mark } = found as { from: number; to: number; mark: Mark };
  return { from: from + $position.start(), to: to + $position.start(), mark };
}

/** Asks for the address of a link, for the selected text or the link at the cursor. */
export function editLink(view: EditorView, env: Env): boolean {
  if (!view.editable) return false;
  const { state } = view;
  const { selection } = state;
  if (!(selection instanceof TextSelection)) return false;
  const existing = linkAt(state, selection.from);
  const isInside = existing && selection.to <= existing.to;
  const range = isInside ? existing : { from: selection.from, to: selection.to, mark: null };
  const hasText = range.to > range.from;
  if (!selection.$from.parent.type.allowsMarkType(marks.link)) return true;
  const start = view.coordsAtPos(range.from);
  const end = view.coordsAtPos(range.to);
  const anchor = new DOMRect(start.left, start.top, 1, end.bottom - start.top);
  const address = h("input", {
    class: "text-input",
    placeholder: env.t("linkAddress"),
    "aria-label": env.t("linkAddress"),
    spellcheck: "false",
  });
  const text = h("input", { class: "text-input", placeholder: env.t("linkText"), "aria-label": env.t("linkText") });
  address.value = (range.mark?.attrs.href as string | undefined) ?? "";
  text.value = state.doc.textBetween(range.from, range.to);
  const apply = () => {
    const { tr } = view.state;
    const href = toAddress(address.value);
    let { to } = range;
    const words = text.value || address.value.trim();
    if (words !== state.doc.textBetween(range.from, range.to) && words) {
      tr.insertText(words, range.from, range.to);
      to = range.from + words.length;
    }
    tr.removeMark(range.from, to, marks.link);
    if (href) tr.addMark(range.from, to, marks.link.create({ href }));
    tr.setSelection(TextSelection.create(tr.doc, to)).setStoredMarks([]);
    view.dispatch(tr);
    popup.close();
  };
  const box = h(
    "div",
    {
      class: "edit-box link-box",
      onkeydown: (event: KeyboardEvent) => {
        if (event.isComposing) return;
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          apply();
        } else if (event.key === "Escape") {
          event.preventDefault();
          popup.close();
        }
      },
    },
    address,
    (!hasText || range.mark) && text,
    h("button", { class: "primary", onclick: apply }, env.t("done")),
  );
  const popup = openPopup(box, anchor, { onClose: () => view.focus() });
  address.focus({ preventScroll: true });
  address.select();
  return true;
}

export const isOn = (state: EditorState, type: MarkType) => {
  const { from, to, $from, empty } = state.selection;
  if (empty) return Boolean(type.isInSet(state.storedMarks ?? $from.marks()));
  return state.doc.rangeHasMark(from, to, type);
};

/** Turns the selected text into a formula, or a formula back into text. */
export function toggleMath(view: EditorView): void {
  const { state } = view;
  const { selection } = state;
  if (selection instanceof NodeSelection && selection.node.type === nodes.math_inline) {
    view.dispatch(state.tr.replaceSelectionWith(schema.text(selection.node.attrs.value as string)));
    return;
  }
  const value = state.doc.textBetween(selection.from, selection.to, " ");
  if (value && selection.$from.sameParent(selection.$to)) {
    view.dispatch(state.tr.replaceSelectionWith(nodes.math_inline.create({ value }), false));
  }
}

function formatButtons(view: EditorView, env: Env): HTMLButtonElement[] {
  const mark = (type: MarkType, name: IconName, hint: string) => {
    const button = h("button", { tabindex: -1, title: `${env.t(name)} ${hint}`, "aria-label": env.t(name) }, icon(name));
    button.addEventListener("click", () => {
      toggleMark(type)(view.state, view.dispatch);
      view.focus();
    });
    button.dataset.mark = type.name;
    return button;
  };
  const link = h("button", { tabindex: -1, title: env.t("link"), "aria-label": env.t("link") }, icon("link"));
  link.dataset.mark = "link";
  link.addEventListener("click", () => editLink(view, env));
  const math = h("button", { tabindex: -1, title: env.t("formula"), "aria-label": env.t("formula") }, icon("formula"));
  math.addEventListener("click", () => toggleMath(view));
  return [
    mark(marks.strong, "bold", `${MOD}B`),
    mark(marks.em, "italic", `${MOD}I`),
    mark(marks.strike, "strike", `${MOD}${SHIFT}S`),
    mark(marks.code, "code", `${MOD}E`),
    link,
    math,
  ];
}

function noteButton(env: Env, addNote: () => void): HTMLButtonElement {
  return h("button", { "data-id": "addNote", tabindex: -1, title: env.t("addNoteHint"), "aria-label": env.t("addNoteHint"), onclick: addNote }, icon("pencil"));
}

function showState(element: HTMLElement, state: EditorState): void {
  for (const button of element.querySelectorAll<HTMLElement>("[data-mark]")) {
    button.setAttribute("aria-pressed", String(isOn(state, marks[button.dataset.mark ?? ""])));
  }
}

/** The first and the last corner of the selected cells. */
function edgesOf(view: EditorView): [DOMRect, DOMRect] {
  const rects = [...view.dom.querySelectorAll(".selectedCell")].map((cell) => cell.getBoundingClientRect());
  const [left, top] = [Math.min(...rects.map((rect) => rect.left)), Math.min(...rects.map((rect) => rect.top))];
  const [right, bottom] = [Math.max(...rects.map((rect) => rect.right)), Math.max(...rects.map((rect) => rect.bottom))];
  return [new DOMRect(left, top, 0, 0), new DOMRect(right, bottom, 0, 0)];
}

/** The formats that appear over selected text. On touch screens they are in the bar below. */
export function selectionToolbar(env: Env, copy: () => void, addNote: () => void): Plugin {
  let isPressed = false;
  return new Plugin({
    view(view) {
      const kindName = new Text();
      const kind = h("button", { class: "toolbar-kind", tabindex: -1 }, kindName, icon("chevron"));
      kind.addEventListener("click", () => {
        const items = kindItems(env, (command) => {
          command(view.state, view.dispatch, view);
          view.focus();
        }, currentKind(view.state));
        openMenu(items, kind.getBoundingClientRect());
      });
      const more = h("button", { tabindex: -1, title: env.t("more"), "aria-label": env.t("more") }, icon("more"));
      more.addEventListener("click", () => {
        openMenu(blockItems(view, env, copy), more.getBoundingClientRect());
      });
      const cells = h("button", { tabindex: -1, title: env.t("table"), "aria-label": env.t("table") }, icon("table"));
      const forCells = ["mergeCells", "splitCell"].map((id) => {
        const button = h("button", { class: "toolbar-text", tabindex: -1, "data-id": id }, env.t(id));
        button.addEventListener("click", () => cellItems().find((item) => item.id === id)?.run?.());
        return button;
      });
      const run = (command: Command) => {
        command(view.state, view.dispatch, view);
        view.focus();
      };
      const cellItems = () => tableItems(view, env, run);
      cells.addEventListener("click", () => openMenu(cellItems(), cells.getBoundingClientRect()));
      const element = h("div", { class: "popup toolbar", role: "toolbar", hidden: true }, kind, ...forCells, ...formatButtons(view, env), cells, noteButton(env, addNote), more);
      element.addEventListener("mousedown", (event) => event.preventDefault());
      document.body.append(element);
      const show = () => {
        const { selection } = view.state;
        const isCells = selection instanceof CellSelection;
        const isText = (selection instanceof TextSelection && !selection.empty) || isCells;
        const isCode = selection.$from.parent.type.spec.code && !isCells;
        const isShown = isText && !isCode && !isPressed && view.editable && !isTouch && !view.composing;
        element.hidden = !isShown;
        if (!isShown) return;
        kind.hidden = isCells;
        more.hidden = isCells;
        cells.hidden = !isCells;
        const ids = isCells ? cellItems().map(({ id }) => id) : [];
        for (const button of forCells) button.hidden = !ids.includes(button.dataset.id ?? "");
        kindName.data = env.t(`kind_${currentKind(view.state) ?? "text"}`);
        showState(element, view.state);
        const [start, end] = isCells ? edgesOf(view) : [view.coordsAtPos(selection.from), view.coordsAtPos(selection.to, -1)];
        const left = isCells || Math.abs(start.top - end.top) < 4 ? (start.left + end.left) / 2 : start.left + element.offsetWidth / 2;
        const top = start.top - element.offsetHeight - 8;
        const bounds = view.dom.closest(".scroll")?.getBoundingClientRect();
        const isAbove = top > (bounds?.top ?? 0);
        const isVisible = end.bottom > (bounds?.top ?? 0) && start.top < (bounds?.bottom ?? innerHeight);
        element.style.visibility = isVisible ? "" : "hidden";
        element.style.top = `${isAbove ? top : end.bottom + 8}px`;
        element.style.left = `${Math.max(8, Math.min(left - element.offsetWidth / 2, innerWidth - element.offsetWidth - 8))}px`;
      };
      const down = () => {
        isPressed = true;
        element.hidden = true;
      };
      const up = () => {
        if (!isPressed) return;
        isPressed = false;
        setTimeout(() => !view.isDestroyed && show(), 0);
      };
      view.dom.addEventListener("pointerdown", down);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
      document.addEventListener("scroll", show, true);
      const blur = () => setTimeout(() => (element.hidden ||= !view.isDestroyed && !view.hasFocus()), 150);
      view.dom.addEventListener("blur", blur);
      return {
        update: show,
        destroy() {
          element.remove();
          window.removeEventListener("pointerup", up);
          window.removeEventListener("pointercancel", up);
          document.removeEventListener("scroll", show, true);
        },
      };
    },
  });
}

/** Offers to open, copy or change the link under the pointer. */
export function linkCard(view: EditorView, env: Env): () => void {
  let timer = 0;
  let popup: ReturnType<typeof openPopup> | null = null;
  let shown: HTMLElement | null = null;
  const show = (link: HTMLAnchorElement) => {
    if (shown === link) return;
    popup?.close();
    shown = link;
    const href = link.getAttribute("href") ?? "";
    const button = (name: string, onclick: () => void) => {
      const element = h("button", { tabindex: -1, "data-id": name, onclick }, env.t(name));
      element.addEventListener("mousedown", (event) => event.preventDefault());
      return element;
    };
    const copy = button("copy", () => {
      copyText(href);
      copy.textContent = env.t("copied");
    });
    const position = view.posAtDOM(link, 0);
    const card = h(
      "div",
      { class: "link-card" },
      h("span", { class: "link-address", title: href }, href),
      button("open", () => env.open(href)),
      copy,
      view.editable &&
        button("edit", () => {
          popup?.close();
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, position)));
          editLink(view, env);
        }),
      view.editable &&
        button("removeLink", () => {
          const found = linkAt(view.state, position + 1) ?? linkAt(view.state, position);
          if (found) view.dispatch(view.state.tr.removeMark(found.from, found.to, marks.link));
          popup?.close();
        }),
    );
    card.addEventListener("pointerenter", () => clearTimeout(timer));
    card.addEventListener("pointerleave", () => hide());
    popup = openPopup(card, link.getClientRects()[0] ?? link.getBoundingClientRect(), {
      onClose: () => {
        shown = null;
        popup = null;
      },
    });
  };
  const hide = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => popup?.close(), 300);
  };
  view.dom.addEventListener("pointerover", (event) => {
    const link = (event.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!link || event.pointerType === "touch" || event.buttons) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => link.isConnected && show(link), 350);
    link.addEventListener("pointerleave", hide, { once: true });
  });
  return () => popup?.close();
}

/** The bar above the keyboard of a phone. */
export function touchBar(view: EditorView, env: Env, actions: { slash(): void; copy(): void; indent(): void; outdent(): void; undo(): void; redo(): void; selectBlock(): void; addNote(): void }): HTMLElement {
  const button = (shape: IconName, name: string, run: () => void) => {
    const element = h("button", { tabindex: -1, "aria-label": env.t(name), title: env.t(name), "data-id": name }, icon(shape));
    element.addEventListener("click", run);
    return element;
  };
  const block = button("grip", "blockActions", () => {
    const cell = cellPlace(view.state);
    if (!(view.state.selection instanceof BlockSelection)) actions.selectBlock();
    openMenu(blockItems(view, env, actions.copy, cell), block.getBoundingClientRect());
  });
  const element = h(
    "div",
    { class: "touch-bar", role: "toolbar" },
    button("plus", "addBlock", actions.slash),
    block,
    button("indent", "indent", actions.indent),
    button("outdent", "outdent", actions.outdent),
    ...formatButtons(view, env),
    noteButton(env, actions.addNote),
    button("undo", "undo", actions.undo),
    button("redo", "redo", actions.redo),
  );
  // The keyboard stays open.
  element.addEventListener("pointerdown", (event) => event.preventDefault());
  element.addEventListener("mousedown", (event) => event.preventDefault());
  return element;
}

export const updateTouchBar = showState;
