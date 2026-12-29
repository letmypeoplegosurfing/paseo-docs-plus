import type { EditorView } from "prosemirror-view";
import { schema } from "../markdown/schema";
import { blockAt, blocksIn, isInside, lastOf, outOfTable, parentOf, type Path, pathAt, positionOf } from "./blocks";
import { BlockSelection } from "./block-selection";
import { emptyLike, emptyText, insertBlocks, moveTo } from "./commands";
import { h, isTouch, openMenu } from "../../viewer/dom";
import { icon } from "../../viewer/icons";
import type { Env } from "./env";
import { blockItems } from "./block-menu";

const { nodes } = schema;
const DRAG_DISTANCE = 4;
/** How far right of an item's text the pointer has to be to drop something into the item. */
const NEST_DISTANCE = 24;
/** Shorter than the time after which phones select a word. */
const HOLD_DELAY = 380;
/** Fingers never rest completely. */
const HOLD_DISTANCE = 8;

/** The element of a block. */
export function elementOf(view: EditorView, path: Path): HTMLElement | null {
  const element = view.nodeDOM(positionOf(view.state.doc, path));
  return element instanceof HTMLElement ? element : null;
}

/** The first line of a block, next to which its handle stands. */
function lineOf(element: HTMLElement): { top: number; height: number } {
  const text = element.matches("p, h1, h2, h3, h4, h5, h6")
    ? element
    : (element.querySelector<HTMLElement>("p, h1, h2, h3, h4, h5, h6, summary, .toggle-title, pre, table") ?? element);
  const rect = text.getBoundingClientRect();
  const style = getComputedStyle(text);
  const line = Number.parseFloat(style.lineHeight) || 24;
  return { top: rect.top + Number.parseFloat(style.paddingTop), height: Math.min(line, rect.height) };
}

interface Drop {
  place: Path;
  line: DOMRect;
}

/** Where dragged blocks would go for a pointer position. */
export function dropAt(view: EditorView, x: number, y: number): Drop | null {
  const { doc } = view.state;
  const visible = (path: Path) => elementOf(view, path)?.getBoundingClientRect();
  /** The deepest block at this height. */
  const search = (parent: Path): Path | null => {
    const blocks = blocksIn(blockAt(doc, parent).node);
    let nearest: Path | null = null;
    for (let index = 0; index < blocks.length; index += 1) {
      const path = [...parent, index];
      const rect = visible(path);
      // The content of a closed toggle.
      if (!rect?.height) continue;
      if (rect.top <= y || !nearest) nearest = path;
      if (rect.top > y) break;
    }
    if (!nearest) return null;
    const { node } = blockAt(doc, nearest);
    const inner = node.type === nodes.table ? [] : blocksIn(node);
    if (!inner.length) return nearest;
    const first = visible([...nearest, 0]);
    const last = visible(nearest);
    if (!first?.height || y < first.top || (last && y > last.bottom)) return nearest;
    return search([...nearest, 0].slice(0, -1)) ?? nearest;
  };
  const path = search([]);
  const element = path && elementOf(view, path);
  if (!element) return null;
  const { node } = blockAt(doc, path);
  const rect = element.getBoundingClientRect();
  const own = blocksIn(node).length && node.type === nodes.list_item ? lineOf(element) : null;
  const height = own ? own.top + own.height - rect.top : rect.height;
  if (y < rect.top + height / 2) {
    return { place: path, line: new DOMRect(rect.left, rect.top - 1, rect.width, 0) };
  }
  const isOpenItem = node.type === nodes.list_item && (blocksIn(node).length > 0 || x > rect.left + NEST_DISTANCE * 2);
  if (isOpenItem) {
    const left = rect.left + NEST_DISTANCE;
    return { place: [...path, 0], line: new DOMRect(left, rect.top + height + 1, rect.right - left, 0) };
  }
  const place = [...parentOf(path), lastOf(path) + 1];
  return { place, line: new DOMRect(rect.left, rect.bottom + 1, rect.width, 0) };
}

/** The + and the grip next to the block under the pointer, and dragging blocks. */
export class Handles {
  private readonly element: HTMLElement;
  private readonly line = h("div", { class: "drop-line", hidden: true });
  private path: Path | null = null;
  private isBusy = false;

  constructor(
    private readonly view: EditorView,
    private readonly env: Env,
    private readonly scroller: HTMLElement,
    private readonly copy: () => void,
  ) {
    const plus = h(
      "button",
      { class: "handle-plus", tabindex: -1, title: env.t("addBlock"), "aria-label": env.t("addBlock") },
      icon("plus"),
    );
    const grip = h(
      "button",
      { class: "handle-grip", tabindex: -1, title: env.t("dragBlock"), "aria-label": env.t("dragBlock") },
      icon("grip"),
    );
    this.element = h("div", { class: "handles", contenteditable: "false", hidden: true }, plus, grip);
    scroller.append(this.element, this.line);
    plus.addEventListener("mousedown", (event) => event.preventDefault());
    plus.addEventListener("click", (event) => this.add(event.altKey));
    grip.addEventListener("pointerdown", (event) => this.press(event, grip));
    scroller.addEventListener("pointermove", (event) => {
      if (event.pointerType === "mouse" && !this.isBusy && !event.buttons) this.follow(event);
    });
    scroller.addEventListener("pointerleave", () => this.hide());
    if (isTouch) this.watchFinger();
  }

  /**
   * A long press picks up a block. While the text is edited, it selects words as everywhere else on
   * the phone, and the bar above the keyboard has the actions for blocks.
   */
  private watchFinger(): void {
    const { view, scroller } = this;
    let timer = 0;
    let first: PointerEvent | null = null;
    /** Until the next touch, because the finger's last events come after the block was let go. */
    let isHeld = false;
    const forget = () => {
      clearTimeout(timer);
      first = null;
      scroller.classList.remove("pressed");
    };
    scroller.addEventListener("pointerdown", (event) => {
      forget();
      isHeld = false;
      const target = event.target as Element;
      if (event.pointerType === "mouse" || !event.isPrimary || !view.editable || view.hasFocus() || this.isBusy) return;
      if (!view.dom.contains(target) || target.closest("a, button, input, select, summary, table")) return;
      first = event;
      scroller.classList.add("pressed");
      timer = window.setTimeout(() => {
        const path = this.pathNear(event.clientX, event.clientY);
        if (!path) return forget();
        isHeld = true;
        this.select(path);
        this.drag(event, () => openMenu(blockItems(view, this.env, this.copy), new DOMRect(event.clientX, event.clientY, 0, 0)));
      }, HOLD_DELAY);
    });
    scroller.addEventListener("pointermove", (event) => {
      if (!first || this.isBusy) return;
      if (Math.hypot(event.clientX - first.clientX, event.clientY - first.clientY) > HOLD_DISTANCE) forget();
    });
    for (const name of ["pointerup", "pointercancel"]) window.addEventListener(name, forget);
    // The page would scroll under the block.
    scroller.addEventListener("touchmove", (event) => this.isBusy && event.preventDefault(), { passive: false });
    scroller.addEventListener("contextmenu", (event) => (first || isHeld) && event.preventDefault());
    // A tap after a long press would open the keyboard.
    scroller.addEventListener("touchend", (event) => isHeld && event.preventDefault(), { passive: false });
  }

  /** Selects a block unless it already is, perhaps with others. */
  private select(path: Path): void {
    const { selection, doc, tr } = this.view.state;
    const isSelected =
      selection instanceof BlockSelection &&
      String(selection.parent) === String(parentOf(path)) &&
      lastOf(path) >= selection.start &&
      lastOf(path) <= selection.end;
    if (!isSelected) this.view.dispatch(tr.setSelection(BlockSelection.create(doc, parentOf(path), lastOf(path))));
  }

  hide(): void {
    if (this.isBusy) return;
    this.element.hidden = true;
    this.path = null;
  }

  /** The block at a height, wherever the pointer is between the left and the right edge. */
  pathNear(x: number, y: number): Path | null {
    const box = this.view.dom.getBoundingClientRect();
    const style = getComputedStyle(this.view.dom);
    const left = box.left + Number.parseFloat(style.paddingLeft);
    const right = box.right - Number.parseFloat(style.paddingRight);
    // From the text to the left, the first element is the outer block. Inside, it is the inner one.
    const at = this.view.posAtCoords({ left: Math.max(left + 2, Math.min(x, right - 2)), top: y });
    if (!at) return null;
    const { doc } = this.view.state;
    const path = pathAt(doc, at.inside >= 0 ? Math.max(at.inside, at.pos - 1) : at.pos, true);
    return path && outOfTable(doc, path);
  }

  private follow(event: PointerEvent): void {
    if (!this.view.editable && !(this.view.state.selection instanceof BlockSelection)) return this.hide();
    if (this.element.contains(event.target as globalThis.Node)) return;
    const path = this.pathNear(event.clientX, event.clientY);
    if (!path || String(path) === String(this.path)) return;
    this.show(path);
  }

  private show(path: Path): void {
    const element = elementOf(this.view, path);
    if (!element) return;
    this.path = path;
    const box = this.scroller.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const { top, height } = lineOf(element);
    const { list } = blockAt(this.view.state.doc, path);
    // Bullets and numbers stand left of their item.
    const isTask = element.classList.contains("task");
    const left = rect.left - (list && !isTask ? 24 : 0);
    this.element.hidden = false;
    this.element.style.left = `${left - box.left - this.element.offsetWidth - 4}px`;
    this.element.style.top = `${top + height / 2 - box.top + this.scroller.scrollTop - 12}px`;
  }

  private add(isAbove: boolean): void {
    if (!this.path) return;
    const block = blockAt(this.view.state.doc, this.path);
    const isEmpty = block.node.type === nodes.paragraph && !block.node.content.size;
    const { view } = this;
    if (!isEmpty) {
      const place = isAbove ? this.path : [...parentOf(this.path), lastOf(this.path) + 1];
      insertBlocks(place, [block.list ? emptyLike(block) : emptyText()])(view.state, view.dispatch);
    } else {
      const { tr, doc } = view.state;
      const start = positionOf(doc, this.path) + 1;
      view.dispatch(tr.setSelection(BlockSelection.near(doc.resolve(start))));
    }
    view.focus();
    // The same menu as after a slash.
    view.someProp("handleTextInput", (handle) =>
      handle(view, view.state.selection.from, view.state.selection.from, "/", () => view.state.tr),
    );
    this.hide();
  }

  private press(event: PointerEvent, grip: HTMLElement): void {
    if (event.button !== 0 || !this.path) return;
    event.preventDefault();
    const { view, path } = this;
    this.select(path);
    view.dom.focus({ preventScroll: true });
    this.drag(event, () => {
      const items = blockItems(view, this.env, this.copy);
      openMenu(items, grip.getBoundingClientRect());
    });
  }

  /** Moves the selected blocks with the pointer. `onClick` runs if it did not move. */
  drag(start: PointerEvent, onClick: () => void): void {
    const { view, scroller } = this;
    const { selection } = view.state;
    if (!(selection instanceof BlockSelection)) return;
    const source = { parent: selection.parent, from: selection.start, to: selection.end };
    let ghost: HTMLElement | null = null;
    let drop: Drop | null = null;
    let last = start;
    this.isBusy = true;
    const move = (event: PointerEvent) => {
      last = event;
      const distance = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY);
      if (!ghost && distance < DRAG_DISTANCE) return;
      ghost ??= this.createGhost(source);
      ghost.style.transform = `translate(${event.clientX + 8}px, ${event.clientY + 4}px)`;
      update();
    };
    const update = () => {
      drop = dropAt(view, last.clientX, last.clientY);
      if (drop) {
        const { parent, from, to } = source;
        const { place } = drop;
        const isSelf = place.length > parent.length && [...Array(to - from + 1).keys()].some((index) => isInside(place, [...parent, from + index]));
        if (isSelf) drop = null;
      }
      const box = scroller.getBoundingClientRect();
      this.line.hidden = !drop;
      if (!drop) return;
      this.line.style.left = `${drop.line.left - box.left}px`;
      this.line.style.top = `${drop.line.top - box.top + scroller.scrollTop - 1}px`;
      this.line.style.width = `${drop.line.width}px`;
    };
    // The page scrolls while the pointer is near its edges.
    const timer = window.setInterval(() => {
      if (!ghost) return;
      const box = scroller.getBoundingClientRect();
      const near = 48;
      const up = Math.max(0, box.top + near - last.clientY);
      const down = Math.max(0, last.clientY - box.bottom + near);
      if (!up && !down) return;
      scroller.scrollTop += (down - up) / 3;
      update();
    }, 16);
    const finish = (isDone: boolean) => {
      clearInterval(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onKey, true);
      const hadGhost = Boolean(ghost);
      ghost?.remove();
      this.line.hidden = true;
      this.isBusy = false;
      if (!isDone) return;
      if (!hadGhost) onClick();
      else if (drop) {
        moveTo(source, drop.place, last.altKey)(view.state, view.dispatch);
        this.hide();
      }
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      finish(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onKey, true);
  }

  private createGhost(source: { parent: Path; from: number; to: number }): HTMLElement {
    const ghost = h("div", { class: "drag-ghost document" });
    for (let index = source.from; index <= Math.min(source.to, source.from + 4); index += 1) {
      const element = elementOf(this.view, [...source.parent, index]);
      if (element) ghost.append(element.cloneNode(true));
    }
    document.body.append(ghost);
    return ghost;
  }
}
