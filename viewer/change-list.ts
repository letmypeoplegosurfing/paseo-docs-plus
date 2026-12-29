import { icon } from "./icons";
import { addStyle, button, element } from "./style";

export interface Tick {
  kind: "added" | "edited" | "deleted" | "moved";
  /** How far down the document the change is, from 0 to 1. Without it, it is on another sheet. */
  at?: number;
}

export interface ChangeListLabels {
  previousChange: string;
  nextChange: string;
  /** For a document that is too large to compare. */
  notCompared: string;
}

/** The keys that go to the previous and the next change. */
export interface ChangeKeys {
  previous: string;
  next: string;
  directionOf(event: KeyboardEvent): 1 | -1 | undefined;
}

const ARROWS: ChangeKeys = {
  previous: "Alt+↑",
  next: "Alt+↓",
  directionOf(event) {
    if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    // Editors use these keys themselves.
    if ((event.target as Element).closest?.("input, textarea, [contenteditable]")) return;
    return event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : undefined;
  },
};

/** Ticks closer than this part of the height could not be told apart. */
const RESOLUTION = 400;

/**
 * Goes through the changes of a document: buttons with a counter in `bar`, ticks beside the
 * scrollbar of `scroller`, and keys. The parent of `scroller` has to be positioned.
 */
export function createChangeList({ bar, scroller, labels, heightOf, show, keys = ARROWS, insetOf }: {
  bar: HTMLElement;
  scroller: HTMLElement;
  labels: ChangeListLabels;
  /** How much of `scroller` shows the document. */
  heightOf(): number;
  /** Runs when someone goes to a change. */
  show(index: number): void;
  keys?: ChangeKeys;
  /** How much space the scrollbar takes up, if it is not the one of `scroller` itself. */
  insetOf?(): number;
}) {
  addStyle();
  let ticks: Tick[] = [];
  let current = -1;
  const place = button("place", labels.nextChange, "", () => step(1));
  const holder = element("span", "changes",
    button("", `${labels.previousChange} (${keys.previous})`, icon("previousChange"), () => step(-1)),
    place,
    button("", `${labels.nextChange} (${keys.next})`, icon("nextChange"), () => step(1)));
  holder.hidden = true;
  bar.append(holder);
  const rail = element("div", "rail");
  scroller.after(rail);
  const layOut = () => {
    // Beside a scrollbar that takes up space, and at the edge otherwise.
    rail.style.right = `${insetOf?.() ?? scroller.offsetWidth - scroller.clientWidth}px`;
    rail.style.top = `${scroller.offsetTop}px`;
    rail.style.height = `${heightOf()}px`;
    rail.style.bottom = "auto";
  };
  new ResizeObserver(layOut).observe(scroller);

  function select(index: number) {
    current = index;
    draw();
  }
  function step(direction: 1 | -1) {
    if (!ticks.length) return;
    // Going back from nowhere starts at the last one.
    select(current < 0 && direction < 0 ? ticks.length - 1 : (current + direction + ticks.length) % ticks.length);
    show(current);
  }
  function draw() {
    holder.hidden = !ticks.length;
    place.replaceChildren(...(current < 0 ? [element("span", "dot"), String(ticks.length)] : [`${current + 1}/${ticks.length}`]));
    const taken = new Set<string>();
    rail.replaceChildren(...ticks.flatMap(({ kind, at }, index) => {
      if (at === undefined) return [];
      const key = `${kind === "edited" ? "added" : kind} ${Math.round(at * RESOLUTION)}`;
      if (taken.has(key) && index !== current) return [];
      taken.add(key);
      const tick = button(kind, `${index + 1}/${ticks.length}`, "", () => {
        select(index);
        show(index);
      });
      tick.tabIndex = -1;
      tick.classList.toggle("current", index === current);
      tick.style.top = `calc(${(Math.min(1, Math.max(0, at)) * 100).toFixed(2)}% - ${at * 3}px)`;
      return [tick];
    }));
  }
  addEventListener("keydown", (event) => {
    const direction = keys.directionOf(event);
    if (!direction) return;
    event.preventDefault();
    step(direction);
  });

  return {
    step,
    select,
    get current() {
      return current;
    },
    /** Shows other changes. */
    set(next: Tick[]) {
      ticks = next;
      select(-1);
      layOut();
    },
    /** The same changes at other places. */
    move(next: Tick[]) {
      ticks = next;
      draw();
    },
    /** Tells that there is no comparison. */
    setTooLarge() {
      this.set([]);
      holder.hidden = false;
      place.replaceChildren(element("span", "dot"), "?");
      place.title = labels.notCompared;
    },
  };
}
