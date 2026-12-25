import { h, isMod, isTouch, type MenuItem, openMenu } from "./editor/dom";
import type { Env } from "./editor/env";
import { addImages } from "./editor/clipboard";
import { answer, collector, createEnv, type Message, post, refreshImage } from "./host";
import { Plain } from "./plain";
import { Review } from "./review";
import { Rich } from "./rich";
import { page } from "./style";
import type { Surface } from "./surface";
import { fromBase64, type Status, Sync } from "./sync";
import { decodeText } from "./text-file";

interface ViewOptions {
  highlightChanges: boolean;
  smallText: boolean;
  fullWidth: boolean;
  webImages: boolean;
}

interface Start {
  isMarkdown: boolean;
  isEditable: boolean;
  /** Why the file cannot be changed here. */
  note?: string;
  labels: Record<string, string>;
  locale: string;
  options: ViewOptions;
  recent: string[];
  draft?: { base: string; mine: string } | { baseData: string; mineData: string } | null;
}

const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

document.head.append(h("style", {}, page));

const receiveFile = collector();
let editor: Editor | null = null;

window.addEventListener("message", ({ source, data }) => {
  if (source !== window.parent || typeof data?.type !== "string") return;
  const message = data as Message;
  if (message.type === "theme") showTheme(message.colors as Record<string, string>, message.isDark as boolean);
  else if (message.type === "start") editor ??= new Editor(message as unknown as Start);
  else if (message.type === "reply") answer(message);
  else editor?.receive(message);
});
post({ type: "ready" });

function showTheme(colors: Record<string, string>, isDark: boolean): void {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(colors)) root.style.setProperty(`--${name}`, value);
  const scheme = isDark ? "dark" : "light";
  if (root.dataset.scheme === scheme) return;
  root.dataset.scheme = scheme;
  window.dispatchEvent(new Event("scheme"));
}

class Editor {
  private readonly env: Env;
  private readonly sync: Sync;
  private readonly t: Env["t"];
  private surface: Surface | null = null;
  /** The rendered view keeps its history while its source is shown. */
  private rich: Rich | null = null;
  private isRichStale = false;
  private options: ViewOptions;
  private zoom = 1;
  private readonly review: Review;
  private wordTimer = 0;
  private outlineTimer = 0;

  private readonly status = h("button", { id: "status", tabindex: -1, onclick: () => this.sync.send(true) });
  private readonly count = h("span", { id: "words" });
  private readonly changes = h("span", { id: "changes" });
  private readonly notes = h("span", { id: "notes" });
  private readonly percent = h("button", { id: "percent", onclick: () => this.setZoom(1) }, "100%");
  private readonly source = h("button", { id: "source", "aria-pressed": "false", onclick: () => this.toggleSource() }, "</>");
  private readonly banner = h("div", { id: "banner", hidden: true });
  private readonly notice = h("div", { id: "notice", role: "status", hidden: true });
  private readonly main = h("div", { id: "main" });
  private readonly outline = h("nav", { id: "outline", hidden: true });
  private readonly find: HTMLElement;
  private readonly query: HTMLInputElement;
  private readonly replacement: HTMLInputElement;
  private readonly matches = h("span", { id: "matches" });

  constructor(private readonly start: Start) {
    const { labels, isEditable } = start;
    document.documentElement.lang = start.locale;
    this.options = start.options;
    this.t = (key, values = {}) =>
      (labels[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? ""));
    const { t } = this;
    this.env = createEnv({ t, isDark: () => document.documentElement.dataset.scheme === "dark", open: (address) => this.open(address), hasWebImages: () => this.options.webImages });
    this.sync = new Sync({
      getText: () => this.surface?.getText() ?? "",
      start: (text) => this.show(text),
      setText: (text, isUndoable) => {
        const before = this.surface?.getText();
        this.update(text, isUndoable);
        if (before !== undefined && !isUndoable) this.review.update(before, text);
      },
      onStatus: (status, detail) => this.showStatus(status, detail),
      onUnreadable: () => post({ type: "unreadable" }),
      post,
    });

    const button = (id: string, icon: string | Element, run: (event: MouseEvent) => void, isShown = true) =>
      isShown && h("button", { id, tabindex: -1, title: t(id), "aria-label": t(id), onclick: run }, icon);
    this.source.title = t("sourceMode");
    this.source.setAttribute("aria-label", t("sourceMode"));
    this.percent.title = t("resetZoom");
    this.query = h("input", { id: "query", placeholder: t("find"), "aria-label": t("find"), spellcheck: "false" });
    this.replacement = h("input", { id: "replacement", placeholder: t("replaceWith"), "aria-label": t("replaceWith"), spellcheck: "false" });
    const bar = h(
      "div",
      { id: "bar" },
      this.status,
      this.count,
      this.changes,
      h("span", { class: "space" }),
      this.notes,
      button("findOpen", searchIcon(), () => this.openFind()),
      button("contents", "☰", (event) => this.openContents(event), start.isMarkdown),
      start.isMarkdown && this.source,
      button("zoomOut", "−", () => this.stepZoom(-1)),
      this.percent,
      button("zoomIn", "+", () => this.stepZoom(1)),
      button("viewOptions", "⋯", (event) => this.openOptions(event)),
    );
    this.find = h(
      "div",
      { id: "find", hidden: true },
      h("span", { class: "group" }, this.query, this.matches, button("previous", "↑", () => this.step(-1)), button("next", "↓", () => this.step(1))),
      isEditable &&
        h(
          "span",
          { class: "group" },
          this.replacement,
          h("button", { id: "replace", onclick: () => this.replace(false) }, t("replace")),
          h("button", { id: "replaceAll", onclick: () => this.replace(true) }, t("replaceAll")),
        ),
      button("close", "✕", () => this.closeFind()),
    );
    this.query.addEventListener("input", () => this.search());
    this.find.addEventListener("keydown", (event) => this.findKey(event));
    this.main.append(this.outline);
    document.body.append(bar, this.find, this.banner, this.main, this.notice);
    this.review = new Review({
      t,
      main: this.main,
      changesBar: this.changes,
      notesBar: this.notes,
      pageLines: () => (this.rich && this.surface ? this.rich.lines(this.surface.getText()) : (this.surface?.lines() ?? [])),
      post,
    });
    if (start.note) this.showBanner(start.note);
    this.applyOptions();
    window.addEventListener("keydown", (event) => this.key(event), true);
    window.addEventListener("notice", (event) => this.showNotice((event as CustomEvent<string>).detail));
    // The app may close the frame soon after this.
    window.addEventListener("blur", () => this.sync.send(true));
    // The next click may close the tab.
    document.documentElement.addEventListener("mouseleave", () => this.sync.hurry());
    document.addEventListener("visibilitychange", () => document.hidden && this.sync.send(true));
    // Files that are dropped next to the text must not replace the page.
    for (const name of ["dragover", "drop"]) window.addEventListener(name, (event) => event.preventDefault());
    this.followKeyboard();
    const { draft } = start;
    if (!draft) return;
    const read = (data: string) => decodeText(fromBase64(data))?.text ?? "";
    this.sync.restore("mine" in draft ? draft : { base: read(draft.baseData), mine: read(draft.mineData) });
  }

  receive(message: Message): void {
    if (message.type === "file") {
      const bytes = receiveFile(message);
      if (bytes) this.sync.receive(bytes, message.epoch as number);
    } else if (message.type === "saved") this.sync.saved(message.sequence as number, message.epoch as number);
    else if (message.type === "failed") this.sync.failed(message.reason as string);
    else if (message.type === "deleted") this.showStatus("deleted");
    else if (message.type === "notice") this.showNotice(message.text as string);
    else if (message.type === "flush") this.sync.send(true);
    else if (message.type === "image") refreshImage(message.source as string);
    else if (message.type === "notes") this.review.setNotes(message.notes as Parameters<Review["setNotes"]>[0]);
    else if (message.type === "options") {
      this.options = message.options as ViewOptions;
      this.applyOptions();
    }
  }

  // The text

  private createScroller(): HTMLElement {
    const scroller = h("div", { class: "scroll" }, h("div", { class: "page" }));
    this.main.prepend(scroller);
    scroller.addEventListener("scroll", () => this.markPlace(), { passive: true });
    return scroller;
  }

  private show(text: string): void {
    this.surface = this.start.isMarkdown ? this.tryRich(text) : this.createPlain(text);
    this.review.attach(this.surface, this.scroller);
    this.changed();
    post({ type: "shown" });
  }

  /** Whatever goes wrong with showing a document, its text can be read and edited. */
  private tryRich(text: string): Surface {
    try {
      return this.createRich(text);
    } catch (error) {
      console.error(error);
      return this.leaveRich(text);
    }
  }

  private leaveRich(text: string): Plain {
    this.review.detach();
    this.rich?.touchBar?.remove();
    this.rich?.destroy();
    this.rich = null;
    this.main.querySelectorAll(".scroll").forEach((scroller) => scroller.remove());
    this.source.hidden = true;
    this.showNotice(this.t("notShown"));
    return this.createPlain(text);
  }

  private createRich(text: string): Rich {
    this.rich = new Rich(text, {
      env: this.env,
      scroller: this.createScroller(),
      isEditable: this.start.isEditable,
      recent: this.start.recent,
      onRecent: (ids) => post({ type: "recent", ids }),
      onChange: () => this.edited(),
      onSelection: () => this.countLater(),
      pickImage: () => this.pickImage(),
      addNote: () => this.review.startNote(),
    });
    if (this.rich.touchBar) document.body.append(this.rich.touchBar);
    return this.rich;
  }

  private createPlain(text: string): Plain {
    return new Plain(this.createScroller(), text, {
      isMarkdown: this.start.isMarkdown,
      isEditable: this.start.isEditable,
      label: this.t("text"),
      onChange: () => this.edited(),
      onSelection: () => this.countLater(),
    });
  }

  private edited(): void {
    this.sync.edited();
    this.changed();
  }

  private changed(): void {
    this.countLater();
    clearTimeout(this.outlineTimer);
    this.outlineTimer = window.setTimeout(() => this.showOutline(), 200);
    if (!this.find.hidden) this.showMatches();
    this.review.changed();
  }

  private update(text: string, isUndoable: boolean): void {
    if (!this.surface) return;
    try {
      this.surface.setText(text, isUndoable);
    } catch (error) {
      console.error(error);
    }
    // What is shown is what gets saved, so it must never be an older text.
    if (this.surface.getText() !== text) {
      this.surface = this.leaveRich(text);
      this.review.attach(this.surface, this.scroller);
    }
    if (this.surface !== this.rich) this.isRichStale = true;
    this.changed();
  }

  private toggleSource(): void {
    if (!this.surface || !this.start.isMarkdown) return;
    this.closeFind();
    const { surface, rich } = this;
    this.review.detach();
    const before = this.scroller;
    const place = before.scrollTop / Math.max(1, before.scrollHeight - before.clientHeight);
    const text = surface.getText();
    const isSource = surface === rich;
    if (isSource) {
      before.hidden = true;
      this.surface = this.createPlain(text);
      this.isRichStale = false;
    } else if (rich) {
      surface.destroy();
      before.remove();
      this.surface = rich;
      (rich.view.dom.closest(".scroll") as HTMLElement).hidden = false;
      // Changes in the source can be undone as one step, but not those that came from outside.
      if (rich.getText() !== text) this.update(text, !this.isRichStale);
    }
    if (rich?.touchBar) rich.touchBar.hidden = isSource;
    this.source.setAttribute("aria-pressed", String(isSource));
    this.review.attach(this.surface, this.scroller);
    this.scroller.scrollTop = place * (this.scroller.scrollHeight - this.scroller.clientHeight);
    this.surface.focus();
    this.changed();
  }

  private get scroller(): HTMLElement {
    return this.main.querySelector<HTMLElement>(".scroll:not([hidden])") as HTMLElement;
  }

  private pickImage(): void {
    const input = h("input", { type: "file", accept: "image/*", multiple: true });
    input.addEventListener("change", () => {
      if (this.rich) void addImages(this.rich.view, this.env, [...(input.files ?? [])]);
    });
    input.click();
  }

  private open(address: string): void {
    if (address.startsWith("#")) {
      if (address.length > 1 && !this.rich?.goTo(address.slice(1))) this.showNotice(this.t("noHeading"));
      return;
    }
    post({ type: "open", address });
  }

  // What the bar shows

  private showStatus(status: Status, detail = ""): void {
    const { t } = this;
    if (!this.start.isEditable) return;
    this.status.dataset.state = status;
    this.status.textContent = t(`status_${status}`);
    this.status.title = status === "failed" ? `${detail}\n${t("retry")}` : t("saveNow");
    if (status === "conflict") this.showConflict();
    else if (status === "deleted") {
      this.showBanner(t("deleted"), [t("saveAgain"), () => {
        this.banner.hidden = true;
        this.sync.createAgain();
      }]);
    } else if (status === "unencodable") {
      this.showBanner(t("unencodable", { letters: detail }), [t("saveAsUnicode"), () => {
        this.banner.hidden = true;
        this.sync.useUnicode();
      }]);
    } else if (status === "failed") this.showBanner(t("notSaved", { reason: detail }), [t("retry"), () => this.sync.send(true)]);
    else if (status === "saved") this.banner.hidden = !this.start.note;
  }

  private showBanner(text: string, ...actions: [label: string, run: () => void][]): void {
    this.banner.replaceChildren(
      h("span", { class: "text" }, text),
      ...actions.map(([label, run]) => h("button", { onclick: run }, label)),
    );
    this.banner.hidden = false;
  }

  /** Both versions of every place that was changed twice. */
  private showConflict(): void {
    const { t } = this;
    const choose = (choice: "mine" | "theirs" | "both") => () => {
      this.banner.hidden = true;
      this.sync.choose(choice);
      this.surface?.focus();
    };
    const merged = this.sync.compare();
    this.showBanner(
      t("conflict", { number: merged?.conflicts ?? 1 }),
      [t("keepMine"), choose("mine")],
      [t("useFile"), choose("theirs")],
      [t("keepBoth"), choose("both")],
    );
    const places = (merged?.parts ?? []).flatMap((part) =>
      Array.isArray(part)
        ? []
        : [h("tr", {}, h("td", {}, part.mine.join("\n") || "—"), h("td", {}, part.theirs.join("\n") || "—"))],
    );
    this.banner.append(
      h(
        "details",
        {},
        h("summary", {}, t("compare")),
        h("table", {}, h("tr", {}, h("th", {}, t("myVersion")), h("th", {}, t("fileVersion"))), ...places),
      ),
    );
  }

  private showNotice(text: string): void {
    this.notice.textContent = text;
    this.notice.hidden = false;
    setTimeout(() => (this.notice.hidden = true), 4000);
  }

  private countLater(): void {
    clearTimeout(this.wordTimer);
    this.wordTimer = window.setTimeout(() => {
      const text = this.surface?.words() ?? "";
      const words = countWords(text, this.start.locale).toLocaleString(this.start.locale);
      const letters = [...text.replace(/\s/g, "")].length.toLocaleString(this.start.locale);
      this.count.textContent = this.t(this.surface?.hasSelection() ? "wordsSelected" : "words", { number: words });
      this.count.title = this.t("letters", { number: letters });
    }, 250);
  }

  private stepZoom(direction: -1 | 1): void {
    const index = ZOOMS.findIndex((value) => value >= this.zoom - 0.001);
    this.setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, index + direction))]);
  }

  private setZoom(zoom: number): void {
    this.zoom = zoom;
    this.percent.textContent = `${Math.round(zoom * 100)}%`;
    document.documentElement.style.setProperty("--zoom", String(zoom));
  }

  private applyOptions(): void {
    const { classList } = document.body;
    classList.toggle("no-marks", !this.options.highlightChanges);
    classList.toggle("small-text", this.options.smallText);
    classList.toggle("full-width", this.options.fullWidth);
    // Those that wait for a click do not have to any more.
    const waiting = this.options.webImages ? document.querySelectorAll("button.image-placeholder") : [];
    waiting.forEach((element) => element.dispatchEvent(new Event("refresh")));
  }

  private openOptions(event: MouseEvent): void {
    const { t } = this;
    const option = (name: keyof ViewOptions): MenuItem => ({
      id: name,
      label: t(name),
      isOn: this.options[name],
      run: () => {
        this.options = { ...this.options, [name]: !this.options[name] };
        this.applyOptions();
        post({ type: "option", name, value: this.options[name] });
      },
    });
    const zoom = (id: string, icon: string, direction: -1 | 1): MenuItem => ({ id, icon, label: t(id), run: () => this.stepZoom(direction) });
    openMenu(
      [
        option("smallText"),
        option("fullWidth"),
        option("highlightChanges"),
        ...(this.start.isMarkdown ? [option("webImages")] : []),
        { id: "follow", label: t("follow"), isOn: this.review.isFollowing, run: () => this.review.follow(!this.review.isFollowing) },
        zoom("zoomIn", "+", 1),
        zoom("zoomOut", "−", -1),
      ],
      (event.currentTarget as HTMLElement).getBoundingClientRect(),
    );
  }

  // Headings

  private openContents(event: MouseEvent): void {
    const headings = this.rich?.headings() ?? [];
    if (this.surface !== this.rich) this.toggleSource();
    openMenu(
      headings.length
        ? headings.map(({ level, text, go }, index) => ({ id: String(index), label: `${"\u2003".repeat(level - 1)}${text}`, run: go }))
        : [{ id: "none", label: this.t("noHeadings") }],
      (event.currentTarget as HTMLElement).getBoundingClientRect(),
    );
  }

  private showOutline(): void {
    const headings = this.surface?.headings() ?? [];
    this.outline.hidden = headings.length < 2;
    if (this.outline.hidden) return;
    const top = Math.min(...headings.map(({ level }) => level));
    this.outline.replaceChildren(
      ...headings.map(({ level, text, go }) =>
        h(
          "button",
          { tabindex: -1, "data-depth": Math.min(3, level - top), onclick: go },
          h("span", { class: "line" }),
          h("span", { class: "name" }, text || "—"),
        ),
      ),
    );
    this.markPlace();
  }

  private markPlace(): void {
    if (this.outline.hidden) return;
    const top = this.scroller.getBoundingClientRect().top + 80;
    let current = 0;
    this.surface?.headings().forEach(({ element }, index) => {
      if ((element()?.getBoundingClientRect().top ?? Infinity) <= top) current = index;
    });
    [...this.outline.children].forEach((child, index) => child.toggleAttribute("aria-current", index === current));
  }

  // Search

  private openFind(): void {
    const selected = this.surface?.hasSelection() ? (this.surface.words() ?? "") : "";
    if (selected && !selected.includes("\n")) this.query.value = selected;
    this.find.hidden = false;
    this.query.focus();
    this.query.select();
    this.search();
  }

  private closeFind(): void {
    if (this.find.hidden) return;
    this.find.hidden = true;
    this.surface?.endSearch();
    this.surface?.focus();
  }

  private search(): void {
    this.surface?.search(this.query.value);
    this.showMatches();
  }

  private step(direction: -1 | 1): void {
    this.surface?.step(direction);
    this.showMatches();
  }

  private replace(all: boolean): void {
    this.surface?.replace(this.query.value, this.replacement.value, all);
    this.showMatches();
  }

  private showMatches(): void {
    const [current, count] = this.surface?.matches(this.query.value) ?? [0, 0];
    this.matches.textContent = this.query.value ? `${current}/${count}` : "";
  }

  private findKey(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Escape") this.closeFind();
    else if (event.key === "Enter" && event.target === this.query) this.step(event.shiftKey ? -1 : 1);
    else if (event.key === "Enter" && event.target === this.replacement) this.replace(isMod(event));
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  private key(event: KeyboardEvent): void {
    // The next key could close the tab.
    if (event.key === "Meta" || event.key === "Control") this.sync.hurry();
    if (!isMod(event)) return;
    const { code, shiftKey, altKey } = event;
    if (code === "KeyS" && !shiftKey && !altKey) this.sync.send(true);
    else if (code === "KeyF" && !shiftKey && !altKey) this.openFind();
    else if (code === "KeyF" && altKey) {
      this.openFind();
      this.replacement.focus();
    } else if (code === "KeyG" && !altKey && !this.find.hidden) this.step(shiftKey ? -1 : 1);
    else if (code === "KeyU" && altKey) this.toggleSource();
    else if ((code === "Equal" || code === "NumpadAdd") && !altKey) this.stepZoom(1);
    else if ((code === "Minus" || code === "NumpadSubtract") && !altKey) this.stepZoom(-1);
    else if (code === "Digit0" && !altKey && !shiftKey) this.setZoom(1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  /** On phones, the page ends where the keyboard starts. */
  private followKeyboard(): void {
    const { visualViewport: visible } = window;
    if (!isTouch || !visible) return;
    const fit = () => {
      document.body.style.height = `${visible.height}px`;
      document.body.style.transform = visible.offsetTop ? `translateY(${visible.offsetTop}px)` : "";
    };
    visible.addEventListener("resize", fit);
    visible.addEventListener("scroll", fit);
  }
}

function searchIcon(): Element {
  const shape = '<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>';
  return new DOMParser().parseFromString(shape, "text/html").body.firstElementChild as Element;
}

/** Languages without spaces need to know their words. Long texts are counted by spaces. */
function countWords(text: string, locale: string): number {
  const hasNoSpaces = /[\u3040-\u30ff\u4e00-\u9fff]/.test(text);
  if (!hasNoSpaces || text.length > 300_000 || !("Segmenter" in Intl)) {
    return text.match(/[\p{L}\p{N}][^\s]*/gu)?.length ?? 0;
  }
  let count = 0;
  for (const { isWordLike } of new Intl.Segmenter(locale, { granularity: "word" }).segment(text)) count += isWordLike ? 1 : 0;
  return count;
}
