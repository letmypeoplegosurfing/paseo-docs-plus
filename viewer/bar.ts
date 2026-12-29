import { h, isMod, type MenuItem, openMenu } from "./dom";
import { icon } from "./icons";
import { letterOf } from "./keys";
import { addStyle } from "./style";

/** The texts of the bar, by the names of the messages. */
export const BAR_LABELS = ["find", "previous", "next", "close", "zoomIn", "zoomOut", "viewOptions"] as const;

export interface BarOptions {
  t(id: (typeof BAR_LABELS)[number]): string;
  /** What comes first, such as page numbers. */
  start: Node[];
  /** Buttons between the search and the zoom. */
  tools?: (Node | false)[];
  zoom: { step(direction: 1 | -1): void; reset(): void; resetLabel: string };
  /** What the menu has apart from the zoom. */
  menu(): MenuItem[];
  find: {
    /** Selected text, which is what someone probably looks for. */
    selected(): string;
    search(query: string): void;
    step(direction: 1 | -1): void;
    end(): void;
  };
  /** The fields to replace what was found, and what the button for the search says then. */
  replace?: { label: string; fields: Node | false };
  /** For pages with text to edit, where the text keeps the focus. */
  tabIndex?: -1;
}

export type BarAction = "find" | "next" | "previous" | "zoomIn" | "zoomOut" | "resetZoom";

/** What a key does together with Cmd or Ctrl. */
export function actionOf({ key, code, shiftKey, altKey }: Pick<KeyboardEvent, "key" | "code" | "shiftKey" | "altKey">): BarAction | undefined {
  if (altKey) return;
  const letter = letterOf({ key, code });
  if (letter === "f" && !shiftKey) return "find";
  if (letter === "g") return shiftKey ? "previous" : "next";
  if (code === "Equal" || code === "NumpadAdd" || key === "+") return "zoomIn";
  if (code === "Minus" || code === "NumpadSubtract" || key === "-") return "zoomOut";
  if (code === "Digit0" && !shiftKey) return "resetZoom";
}

/** The bar above every document and the one for the search below it. */
export function createBar({ t, start, tools = [], zoom, menu, find, replace, tabIndex }: BarOptions) {
  addStyle();
  const button = (id: string, label: string, face: string | Node, run: (event: MouseEvent) => void) =>
    h("button", { id, type: "button", tabindex: tabIndex, title: label, "aria-label": label, onclick: run }, face);
  const changes = h("span", { id: "changes" });
  const notes = h("span", { id: "notes" });
  const percent = h("button", { id: "percent", type: "button", tabindex: tabIndex, title: zoom.resetLabel, onclick: () => zoom.reset() }, "100%");
  const query = h("input", { id: "query", placeholder: t("find"), "aria-label": t("find"), spellcheck: "false" });
  const matches = h("span", { id: "matches", role: "status" });

  const openOptions = (event: MouseEvent) =>
    openMenu(
      [
        ...menu(),
        { id: "zoomIn", label: t("zoomIn"), run: () => zoom.step(1) },
        { id: "zoomOut", label: t("zoomOut"), run: () => zoom.step(-1) },
      ],
      (event.currentTarget as HTMLElement).getBoundingClientRect(),
    );
  const bar = h(
    "div",
    { id: "bar" },
    ...start,
    changes,
    h("span", { class: "space" }),
    notes,
    button("findOpen", replace?.label ?? t("find"), icon("search"), () => openFind()),
    ...tools,
    button("zoomOut", t("zoomOut"), icon("minus"), () => zoom.step(-1)),
    percent,
    button("zoomIn", t("zoomIn"), icon("plus"), () => zoom.step(1)),
    button("viewOptions", t("viewOptions"), icon("more"), openOptions),
  );
  const findBar = h(
    "div",
    { id: "find", hidden: true },
    h(
      "span",
      { class: "group" },
      query,
      matches,
      button("previous", t("previous"), icon("up"), () => find.step(-1)),
      button("next", t("next"), icon("down"), () => find.step(1)),
    ),
    replace?.fields,
    button("close", t("close"), icon("close"), () => closeFind()),
  );
  query.addEventListener("input", () => find.search(query.value));
  findBar.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") closeFind();
    else if (event.key === "Enter" && event.target === query) find.step(event.shiftKey ? -1 : 1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });

  function openFind() {
    const selected = find.selected();
    if (selected && !selected.includes("\n")) query.value = selected;
    findBar.hidden = false;
    query.focus();
    query.select();
    find.search(query.value);
  }
  function closeFind() {
    if (findBar.hidden) return;
    findBar.hidden = true;
    find.end();
  }

  return {
    elements: [bar, findBar],
    changes,
    notes,
    query,
    openFind,
    closeFind,
    isFinding: () => !findBar.hidden,
    showMatches(text: string) {
      matches.textContent = text;
    },
    showZoom(value: number) {
      percent.textContent = `${Math.round(value * 100)}%`;
    },
    /** Runs what a key stands for. */
    key(event: KeyboardEvent): void {
      // Both together belong to the system.
      const action = isMod(event) && !(event.metaKey && event.ctrlKey) ? actionOf(event) : undefined;
      if (action === "find") openFind();
      else if ((action === "next" || action === "previous") && !findBar.hidden) find.step(action === "next" ? 1 : -1);
      else if (action === "zoomIn" || action === "zoomOut") zoom.step(action === "zoomIn" ? 1 : -1);
      else if (action === "resetZoom") zoom.reset();
      else return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
