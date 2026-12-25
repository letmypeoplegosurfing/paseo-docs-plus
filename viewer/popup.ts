import { addStyle, button, element } from "./style";

export interface PopupContent {
  title: string;
  /** Text that is not in the document any more. */
  old?: string;
  action?: { label: string; run(): void };
}

/** A small window beside a place in the document. It moves with the place. */
export function createPopup() {
  addStyle();
  let shown: { node: HTMLElement; rectOf: () => DOMRect | undefined } | undefined;
  function hide() {
    shown?.node.remove();
    shown = undefined;
  }
  function layOut() {
    if (!shown) return;
    const rect = shown.rectOf();
    if (!rect || rect.bottom < 0 || rect.top > innerHeight) return hide();
    const { offsetWidth, offsetHeight } = shown.node;
    const fitsBelow = rect.bottom + 6 + offsetHeight <= innerHeight;
    const top = fitsBelow ? rect.bottom + 6 : Math.max(4, rect.top - 6 - offsetHeight);
    shown.node.style.top = `${top}px`;
    shown.node.style.left = `${Math.max(8, Math.min(rect.left - 8, innerWidth - offsetWidth - 8))}px`;
  }
  addEventListener("scroll", (event) => {
    if (event.target !== shown?.node) layOut();
  }, { capture: true, passive: true });
  addEventListener("resize", layOut);
  addEventListener("zoomed", layOut);
  addEventListener("pointerdown", (event) => {
    if (!shown?.node.contains(event.target as Node)) hide();
  }, true);
  addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !shown) return;
    // It must not mean something else as well.
    event.stopPropagation();
    hide();
  }, true);
  return {
    hide,
    show(rectOf: () => DOMRect | undefined, { title, old, action }: PopupContent) {
      hide();
      const node = element("div", "change-popup", element("div", "title", title));
      node.setAttribute("role", "dialog");
      if (old !== undefined) node.append(element("div", "old-text", old));
      if (action) node.append(button("", action.label, action.label, () => { hide(); action.run(); }));
      document.body.append(node);
      shown = { node, rectOf };
      layOut();
    },
  };
}
