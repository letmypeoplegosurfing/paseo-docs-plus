import { icon, type IconName } from "./icons";

type Child = Node | string | null | false | undefined;
type Listeners = { [K in keyof HTMLElementEventMap as `on${K}`]?: (event: HTMLElementEventMap[K]) => void };

/** Creates an element. Attributes that are functions become listeners. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, unknown> & Listeners = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (typeof value === "function") {
      element.addEventListener(name.slice(2), value as EventListener);
    } else {
      element.setAttribute(name, value === true ? "" : String(value));
    }
  }
  element.append(...children.filter((child): child is Node | string => Boolean(child)));
  return element;
}

export const isMac = /Mac|iP(hone|ad|od)/.test(navigator.platform);
// The tests have no window.
export const isTouch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Whether a key was pressed together with Cmd, or Ctrl on other systems. */
export const isMod = (event: KeyboardEvent | MouseEvent) => (isMac ? event.metaKey : event.ctrlKey);

interface Popup {
  element: HTMLElement;
  close(): void;
}

const open: Popup[] = [];

/**
 * Shows an element next to a place on the page. A press outside or Escape closes it.
 * `keepsFocus` is for popups that only look at what is typed elsewhere.
 */
export function openPopup(
  element: HTMLElement,
  anchor: DOMRect | (() => DOMRect | null),
  options: { side?: "below" | "above" | "right"; onClose?(): void; owner?: HTMLElement } = {},
): Popup {
  element.classList.add("popup");
  document.body.append(element);
  const rectOf = () => (typeof anchor === "function" ? anchor() : anchor);
  const place = () => {
    const rect = rectOf();
    if (!rect) return;
    const { innerWidth, innerHeight } = window;
    const { offsetWidth: width, offsetHeight: height } = element;
    let left = options.side === "right" ? rect.right + 4 : rect.left;
    let top = options.side === "right" ? rect.top - 6 : rect.bottom + 6;
    if (options.side === "above" && rect.top > height + 14) top = rect.top - height - 8;
    if (options.side === "right" && left + width > innerWidth - 8) left = rect.left - width - 4;
    if (top + height > innerHeight - 8) {
      const above = rect.top - height - 6;
      top = options.side !== "right" && above > 8 ? above : Math.max(8, innerHeight - height - 8);
    }
    left = Math.max(8, Math.min(left, innerWidth - width - 8));
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  };
  place();
  const observer = new ResizeObserver(place);
  observer.observe(element);
  const popup: Popup = {
    element,
    close() {
      const index = open.indexOf(popup);
      if (index < 0) return;
      // Menus that were opened from this one go with it.
      for (const other of open.splice(index).reverse()) {
        other.element.remove();
        if (other !== popup) other.close();
      }
      observer.disconnect();
      document.removeEventListener("pointerdown", onPress, true);
      document.removeEventListener("scroll", onScroll, true);
      options.onClose?.();
    },
  };
  const onPress = (event: Event) => {
    const target = event.target as globalThis.Node;
    const index = open.indexOf(popup);
    if (open.slice(index).some((other) => other.element.contains(target))) return;
    if (options.owner?.contains(target)) return;
    popup.close();
  };
  const onScroll = (event: Event) => {
    if (element.contains(event.target as globalThis.Node)) return;
    if (typeof anchor === "function") place();
    else popup.close();
  };
  document.addEventListener("pointerdown", onPress, true);
  document.addEventListener("scroll", onScroll, true);
  open.push(popup);
  return popup;
}

export const hasPopup = () => open.length > 0;
export const closePopups = () => open[0]?.close();

export interface MenuItem {
  id: string;
  label: string;
  icon?: IconName;
  hint?: string;
  group?: string;
  isOn?: boolean;
  isDanger?: boolean;
  /** More words that find it. */
  words?: string;
  run?(): void;
  items?(): MenuItem[];
}

/** A list to choose from with the mouse or the arrow keys. */
export class Menu {
  readonly element = h("div", { class: "menu", role: "listbox" });
  private items: MenuItem[] = [];
  private index = 0;
  private child: Popup | null = null;

  constructor(private readonly choose: (item: MenuItem) => void) {
    // The text keeps the focus.
    this.element.addEventListener("mousedown", (event) => {
      if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
    });
  }

  get size(): number {
    return this.items.length;
  }

  show(items: MenuItem[], empty?: string): void {
    this.items = items;
    this.index = 0;
    this.child?.close();
    let group: string | undefined;
    const rows: HTMLElement[] = [];
    items.forEach((item, index) => {
      if (item.group !== group) {
        group = item.group;
        if (group) rows.push(h("div", { class: "menu-group" }, group));
        else if (index > 0) rows.push(h("div", { class: "menu-line" }));
      }
      rows.push(
        h(
          "button",
          {
            class: `menu-item${item.isDanger ? " danger" : ""}`,
            role: "option",
            "data-index": index,
            "data-id": item.id,
            "aria-checked": item.isOn,
            onpointermove: () => this.select(index),
            onclick: () => this.activate(index),
          },
          item.icon && h("span", { class: "menu-icon", "aria-hidden": "true" }, icon(item.icon)),
          h("span", { class: "menu-label" }, item.label),
          item.isOn && h("span", { class: "menu-check" }, icon("check")),
          item.hint && h("span", { class: "menu-hint" }, item.hint),
          item.items && h("span", { class: "menu-hint" }, icon("chevronRight")),
        ),
      );
    });
    if (!items.length && empty) rows.push(h("div", { class: "menu-group" }, empty));
    this.element.replaceChildren(...rows);
    this.select(0);
  }

  private row(index: number): HTMLElement | null {
    return this.element.querySelector(`[data-index="${index}"]`);
  }

  select(index: number): void {
    this.row(this.index)?.removeAttribute("aria-selected");
    this.index = index;
    const row = this.row(index);
    row?.setAttribute("aria-selected", "true");
    row?.scrollIntoView({ block: "nearest" });
  }

  private activate(index: number): void {
    const item = this.items[index];
    if (!item) return;
    if (!item.items) return this.choose(item);
    const menu = new Menu(this.choose);
    menu.show(item.items());
    const row = this.row(index);
    if (!row) return;
    this.child?.close();
    this.child = openPopup(menu.element, row.getBoundingClientRect(), {
      side: "right",
      onClose: () => (this.child = null),
    });
    this.nested = menu;
  }

  private nested: Menu | null = null;

  /** True if the menu used the key. */
  key(key: string): boolean {
    if (this.child && this.nested) {
      if (key === "ArrowLeft" || key === "Escape") {
        this.child.close();
        return true;
      }
      return this.nested.key(key);
    }
    const { length } = this.items;
    if (!length) return false;
    if (key === "ArrowDown") this.select((this.index + 1) % length);
    else if (key === "ArrowUp") this.select((this.index + length - 1) % length);
    else if (key === "Enter" || key === "Tab") this.activate(this.index);
    else if (key === "ArrowRight" && this.items[this.index].items) this.activate(this.index);
    else return false;
    return true;
  }
}

/** Opens a menu that takes the keys until it closes. */
export function openMenu(
  items: MenuItem[],
  anchor: DOMRect,
  options: { side?: "below" | "right"; search?: string; onClose?(): void } = {},
): Popup {
  const menu = new Menu((item) => {
    popup.close();
    item.run?.();
  });
  const box = h("div", { class: "menu-box", tabindex: -1 });
  const input = h("input", {
    class: "menu-search",
    placeholder: options.search,
    "aria-label": options.search,
    oninput: () => {
      const query = input.value.trim().toLowerCase();
      menu.show(items.filter((item) => `${item.label} ${item.words ?? ""} ${item.id}`.toLowerCase().includes(query)));
    },
  });
  if (options.search) box.append(input);
  box.append(menu.element);
  menu.show(items);
  const before = document.activeElement as HTMLElement | null;
  box.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    event.stopPropagation();
    if (menu.key(event.key)) event.preventDefault();
    else if (event.key === "Escape") {
      event.preventDefault();
      popup.close();
    }
  });
  const popup = openPopup(box, anchor, {
    side: options.side,
    onClose: () => {
      if (!document.activeElement || document.activeElement === document.body) before?.focus();
      options.onClose?.();
    },
  });
  (options.search ? input : box).focus({ preventScroll: true });
  return popup;
}
