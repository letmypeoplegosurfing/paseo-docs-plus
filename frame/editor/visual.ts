import { baseKeymap, chainCommands, exitCode, toggleMark } from "prosemirror-commands";
import { gapCursor } from "prosemirror-gapcursor";
import { closeHistory, history, redo, undo } from "prosemirror-history";
import { keydownHandler } from "prosemirror-keymap";
import { DOMSerializer, type Mark as Format, type Node } from "prosemirror-model";
import { type Command, EditorState, Plugin, Selection, TextSelection } from "prosemirror-state";
import { tableEditing } from "prosemirror-tables";
import { AttrStep } from "prosemirror-transform";
import { Decoration, DecorationSet, type EditorProps, EditorView } from "prosemirror-view";
import { classOf, type Edit, type Mark, mapMarks } from "../changes";
import { followText } from "../markdown/links";
import { schema } from "../markdown/schema";
import { blockItems } from "./block-menu";
import { ALONE, isMisplaced, blockAt, blocksIn, isCell, lastOf, parentOf, type Path, pathAt, positionOf } from "./blocks";
import { BlockSelection, cursorIn, targetOf } from "./block-selection";
import { clipboard, storeImages } from "./clipboard";
import {
  activate,
  backspace,
  deleteBlocks,
  duplicateBlocks,
  enter,
  indent,
  moveBlocks,
  outdent,
  selectCurrentBlock,
  selectMore,
  stayInCell,
  toggleAll,
  toggleKind,
} from "./commands";
import { hasPopup, isMod, openMenu } from "../../viewer/dom";
import type { Env } from "./env";
import { emojis } from "./emoji";
import { finder } from "./find";
import { elementOf, Handles } from "./handles";
import { highlighting, isLanguage } from "./highlight";
import { enterBlock, isNewBlock, linkAddress, markdownInput, undoBlockConversion, undoConversion } from "./input";
import { breakAsSpace, nodeViews } from "./node-views";
import { slashMenu, type SlashOptions } from "./slash";
import { cellPlace, enterCell, nextCell, regularTables, TableControls } from "./table";
import { linkCard, selectionToolbar } from "./toolbar";

const { nodes, marks } = schema;

export interface VisualOptions extends Omit<SlashOptions, "edit"> {
  env: Env;
  scroller: HTMLElement;
  isEditable: boolean;
  onChange(doc: Node): void;
  onSelection(): void;
  /** Starts a note about what is selected. */
  addNote(): void;
}

/** Opens the window for the source of a formula or an image. */
export function editNode(view: EditorView, position: number): void {
  const { doc } = view.state;
  let found = -1;
  doc.nodesBetween(Math.max(0, position - 1), Math.min(doc.content.size, position + 2), (node, at) => {
    if (found < 0 && node.isAtom && !node.isText && "value" in node.attrs) found = at;
  });
  const element = found >= 0 ? view.nodeDOM(found) : null;
  if (element instanceof HTMLElement) element.click();
}

/** Moves the cursor over the edge of a format without moving it in the text. */
function crossEdge(direction: -1 | 1): Command {
  return (state, dispatch) => {
    const { $from, empty } = state.selection;
    if (!empty || !$from.parent.isTextblock) return false;
    const { nodeBefore, nodeAfter } = $from;
    const before: readonly Format[] = nodeBefore?.marks ?? [];
    const after: readonly Format[] = nodeAfter?.marks ?? [];
    const now = state.storedMarks ?? $from.marks();
    const formats = (set: readonly Format[]) => set.filter(({ type }) => type !== marks.link);
    const isSame = (a: readonly Format[], b: readonly Format[]) =>
      a.length === b.length && a.every((mark) => mark.isInSet(b));
    const [next, from] = direction > 0 ? [formats(after), formats(before)] : [formats(before), formats(after)];
    if (isSame(next, from) || !isSame(formats(now), from)) return false;
    // At the end of a line, a second press goes to the next one.
    if (!from.length && direction > 0 && !next.length) return false;
    dispatch?.(state.tr.setStoredMarks(next));
    return true;
  };
}

const hardBreak: Command = (state, dispatch) => {
  const { $from } = state.selection;
  const { type } = $from.parent;
  if (type.spec.code || !type.contentMatch.matchType(nodes.hard_break)) return false;
  // Headings and titles are one line in Markdown.
  if (type === nodes.heading || type === nodes.toggle_title) return true;
  dispatch?.(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
  return true;
};

/** Enter in code. A first line that is only a language names the block, as in ```js. */
const codeEnter: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if (!$from.parent.type.spec.code) return false;
  const text = $from.parent.textContent;
  // The Enter that people type after ``` out of habit.
  if (!text && isNewBlock(state)) {
    dispatch?.(state.tr.setSelection(state.selection));
    return true;
  }
  const isAtEnd = $from.parentOffset === text.length;
  if (isAtEnd && !$from.parent.attrs.info && /^[\w+#.-]+$/.test(text) && isLanguage(text.toLowerCase())) {
    const { tr } = state;
    tr.delete($from.start(), $from.end()).setNodeAttribute($from.before(), "info", text);
    dispatch?.(tr);
    return true;
  }
  const [space] = /^[ \t]*/.exec(text.slice(text.lastIndexOf("\n", $from.parentOffset - 1) + 1)) ?? [""];
  dispatch?.(state.tr.insertText(`\n${space.slice(0, $from.parentOffset)}`).scrollIntoView());
  return true;
};

const codeTab =
  (isBack: boolean): Command =>
  (state, dispatch) => {
    const { $from, $to } = state.selection;
    if (!$from.parent.type.spec.code || !$from.sameParent($to)) return false;
    const text = $from.parent.textContent;
    const { tr } = state;
    if (!isBack && state.selection.empty) {
      dispatch?.(tr.insertText("  "));
      return true;
    }
    const first = text.lastIndexOf("\n", $from.parentOffset - 1) + 1;
    const starts = [first];
    for (let at = text.indexOf("\n", first); at >= 0 && at + 1 <= $to.parentOffset; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
    for (const start of starts.reverse()) {
      const position = $from.start() + start;
      if (!isBack) tr.insertText("  ", position);
      else {
        const [space] = /^(?:\t| {1,2})?/.exec(text.slice(start)) ?? [""];
        tr.delete(position, position + space.length);
      }
    }
    dispatch?.(tr);
    return true;
  };

/** An address becomes a link when the line ends after it. */
const linkBefore: Command = (state, dispatch) => {
  const { selection } = state;
  if (selection.empty && !selection.$from.parent.type.spec.code) {
    const tr = linkAddress(state, state.tr, selection.from);
    if (tr.docChanged) dispatch?.(tr);
  }
  return false;
};

/** The arrows go into a block of text after the last block, and past atoms to it. */
const leaveAtEnd: Command = (state, dispatch, view) => {
  const { $from, empty } = state.selection;
  if (!empty || !view?.endOfTextblock("down")) return false;
  const last = state.doc.lastChild;
  const isSpecial = last && ![nodes.paragraph, nodes.heading, nodes.list].includes(last.type as typeof nodes.paragraph);
  if (!isSpecial || $from.after(1) !== state.doc.content.size) return false;
  if (Selection.findFrom(state.doc.resolve($from.after()), 1, true)) return false;
  const { tr } = state;
  tr.insert(tr.doc.content.size, nodes.paragraph.create());
  dispatch?.(tr.setSelection(Selection.atEnd(tr.doc)).scrollIntoView());
  return true;
};

const inBlocks = (command: Command): Command => (state, dispatch, view) =>
  state.selection instanceof BlockSelection && command(state, dispatch, view);

/** Moves the selection of blocks. With `isExtending`, its other end stays. */
function selectNext(direction: -1 | 1, isExtending: boolean): Command {
  return inBlocks((state, dispatch) => {
    const { doc } = state;
    const { parent, first, last, start, end } = state.selection as BlockSelection;
    const count = blocksIn(blockAt(doc, parent).node).length;
    let next: BlockSelection | null = null;
    if (isExtending) {
      const index = last + direction;
      if (index >= 0 && index < count) next = BlockSelection.create(doc, parent, first, index);
      else if (parent.length) next = BlockSelection.create(doc, parentOf(parent), lastOf(parent));
    } else {
      const path = neighbour(doc, [...parent, direction > 0 ? end : start], direction);
      if (path) next = BlockSelection.create(doc, parentOf(path), lastOf(path));
    }
    if (next) dispatch?.(state.tr.setSelection(next));
    return true;
  });
}

/** The block above or below one on the screen, with the blocks inside others. */
function neighbour(doc: Node, path: Path, direction: -1 | 1): Path | null {
  const inner = (at: Path) => {
    const { node } = blockAt(doc, at);
    return node.type === nodes.table || (node.type === nodes.toggle && !node.attrs.open) ? [] : blocksIn(node);
  };
  const skipsFirst = (at: Path) => {
    const { type } = blockAt(doc, at).node;
    return type === nodes.blockquote || type === nodes.callout ? 1 : 0;
  };
  if (direction > 0) {
    if (inner(path).length > skipsFirst(path)) return [...path, skipsFirst(path)];
    for (let at = path; at.length; at = parentOf(at)) {
      const count = blocksIn(blockAt(doc, parentOf(at)).node).length;
      if (lastOf(at) + 1 < count) return [...parentOf(at), lastOf(at) + 1];
    }
    return null;
  }
  const parent = parentOf(path);
  if (lastOf(path) <= (parent.length ? skipsFirst(parent) : 0)) return parent.length ? parent : null;
  let at: Path = [...parent, lastOf(path) - 1];
  while (inner(at).length > skipsFirst(at)) at = [...at, inner(at).length - 1];
  return at;
}

const editSelected: Command = inBlocks((state, dispatch) => {
  const { parent, start } = state.selection as BlockSelection;
  const path = [...parent, start];
  const { node } = blockAt(state.doc, path);
  if (node.isAtom) return true;
  const text = node.isTextblock ? node : (node.firstChild ?? node);
  dispatch?.(cursorIn(state.tr, path, text.content.size));
  return true;
});

const clearSelection: Command = inBlocks((state, dispatch) => {
  const { parent, start } = state.selection as BlockSelection;
  const { tr } = state;
  dispatch?.(cursorIn(tr, [...parent, start], Infinity));
  return true;
});

function keys(env: Env): Record<string, Command> {
  const block = (command: Command): Command => (state, dispatch, view) => {
    command(state, dispatch, view);
    // Never the browser's own meaning, such as a bookmark for Mod-d.
    return true;
  };
  const kinds = ["text", "h1", "h2", "h3", "todo", "bullet", "number", "toggle", "code"] as const;
  const undoAll = chainCommands(undoConversion, undo);
  return {
    ...Object.fromEntries(kinds.map((kind, digit) => [`Mod-Alt-${digit}`, block(toggleKind(kind))])),
    ...Object.fromEntries(kinds.map((kind, digit) => [`Mod-Shift-${digit}`, block(toggleKind(kind))])),
    "Mod-z": block(undoAll),
    "Mod-y": block(redo),
    "Mod-Shift-z": block(redo),
    "Mod-b": block(toggleMark(marks.strong)),
    "Mod-i": block(toggleMark(marks.em)),
    "Mod-u": block(toggleMark(marks.tag, { name: "u" })),
    "Mod-e": block(toggleMark(marks.code)),
    "Mod-Shift-s": block(toggleMark(marks.strike)),
    "Mod-Shift-x": block(toggleMark(marks.strike)),
    "Mod-d": block(duplicateBlocks),
    "Mod-Shift-ArrowUp": block(moveBlocks(-1)),
    "Mod-Shift-ArrowDown": block(moveBlocks(1)),
    "Mod-Enter": chainCommands(activate, exitCode),
    "Mod-Alt-t": block(toggleAll),
    "Mod-a": block(selectMore),
    "Mod-/": (_state, _dispatch, view) => {
      if (!view) return false;
      openMenu(blockItems(view, env, () => copySelection(view)), rectOfTarget(view));
      return true;
    },
    Escape: chainCommands(clearSelection, (state, dispatch) => !hasPopup() && selectCurrentBlock(state, dispatch)),
    Enter: chainCommands(editSelected, codeEnter, enterCell, enterBlock, linkBefore, enter, baseKeymap.Enter),
    "Shift-Enter": chainCommands(editSelected, codeEnter, hardBreak),
    Tab: chainCommands(codeTab(false), nextCell(1, indent), block(indent)),
    "Shift-Tab": chainCommands(codeTab(true), nextCell(-1, outdent), block(outdent)),
    Backspace: chainCommands(inBlocks(deleteBlocks), undoBlockConversion, backspace, baseKeymap.Backspace),
    Delete: chainCommands(inBlocks(deleteBlocks), stayInCell, baseKeymap.Delete),
    ArrowUp: selectNext(-1, false),
    ArrowDown: chainCommands(selectNext(1, false), leaveAtEnd),
    "Shift-ArrowUp": chainCommands(selectNext(-1, true), extendToBlocks(-1)),
    "Shift-ArrowDown": chainCommands(selectNext(1, true), extendToBlocks(1)),
    ArrowLeft: chainCommands(inBlocks(selectNext(-1, false)), crossEdge(-1)),
    ArrowRight: chainCommands(inBlocks(selectNext(1, false)), crossEdge(1)),
    Space: inBlocks(() => true),
  };
}

/** Selecting text past the edge of a block selects whole blocks. */
function extendToBlocks(direction: -1 | 1): Command {
  return (state, dispatch, view) => {
    const { selection, doc } = state;
    if (!(selection instanceof TextSelection) || cellPlace(state)) return false;
    if (!view?.endOfTextblock(direction < 0 ? "up" : "down")) return false;
    const { $head, $anchor } = selection;
    const isAtEdge = direction < 0 ? $head.parentOffset === 0 : $head.parentOffset === $head.parent.content.size;
    if (!isAtEdge || !$head.sameParent($anchor)) return false;
    const path = pathAt(doc, $head.pos, true);
    if (!path) return false;
    const parent = parentOf(path);
    const count = blocksIn(blockAt(doc, parent).node).length;
    const last = Math.max(0, Math.min(count - 1, lastOf(path) + direction));
    dispatch?.(state.tr.setSelection(BlockSelection.create(doc, parent, lastOf(path), last)));
    return true;
  };
}

function rectOfTarget(view: EditorView): DOMRect {
  const target = targetOf(view.state);
  const element = target && elementOf(view, [...target.parent, target.from]);
  const rect = element?.getBoundingClientRect() ?? new DOMRect(100, 100, 0, 0);
  return new DOMRect(rect.left, rect.top, rect.width, Math.min(rect.height, 40));
}

export function copySelection(view: EditorView): void {
  if (view.state.selection.empty) selectCurrentBlock(view.state, view.dispatch, view);
  view.dom.focus({ preventScroll: true });
  document.execCommand("copy");
}

const selectedBlocks = new Plugin({
  props: {
    decorations({ selection, doc }) {
      if (!(selection instanceof BlockSelection)) return null;
      const found: Decoration[] = [];
      for (let index = selection.start; index <= selection.end; index += 1) {
        const path = [...selection.parent, index];
        const from = positionOf(doc, path);
        found.push(Decoration.node(from, from + blockAt(doc, path).node.nodeSize, { class: "selected-block" }));
      }
      return DecorationSet.create(doc, found);
    },
  },
});

/** Shows the source of a diagram while the cursor is in it, and the controls of code. */
const openCode = new Plugin({
  props: {
    decorations({ selection: { $from }, doc }) {
      if (!$from.parent.type.spec.code) return null;
      return DecorationSet.create(doc, [Decoration.node($from.before(), $from.after(), { class: "is-open" })]);
    },
  },
});

/** What an empty line says, and the names of empty headings. */
const placeholders = (env: Env) =>
  new Plugin({
    props: {
      decorations({ selection, doc }) {
        const found: Decoration[] = [];
        const add = (node: Node, position: number, text: string) =>
          found.push(Decoration.node(position, position + node.nodeSize, { class: "empty", "data-placeholder": text }));
        doc.descendants((node, position, parent) => {
          if (!node.isTextblock) return true;
          if (node.content.size) return false;
          const hasCursor = selection.empty && selection.from === position + 1;
          if (node.type === nodes.heading) add(node, position, env.t(`kind_h${node.attrs.level}`));
          else if (node.type === nodes.toggle_title) add(node, position, env.t("kind_toggle"));
          else if (node.type !== nodes.paragraph) return false;
          else if (parent?.type === nodes.list_item && parent.firstChild === node) {
            if (hasCursor) add(node, position, env.t(parent.attrs.checked === null ? "list" : "todo"));
          } else if (parent && isCell(parent)) return false;
          else if (hasCursor || doc.childCount === 1) add(node, position, env.t("placeholder"));
          return false;
        });
        return DecorationSet.create(doc, found);
      },
    },
  });

const linksFollowText = new Plugin({
  appendTransaction(transactions, _, state) {
    // What comes from the file stays as it is there.
    if (!transactions.some((tr) => tr.docChanged && !tr.getMeta(OUTSIDE))) return null;
    const { tr } = state;
    followText(tr);
    return tr.docChanged ? tr : null;
  },
});

interface Marked {
  marks: readonly Mark[];
  /** The change that someone went to last. */
  current: number;
  set: DecorationSet;
}
/** On transactions with a newer version of the file. */
export const OUTSIDE = "outside";

/** What somebody else changed. The marks are not in the document, but move along with its text. */
export const changeMarks: Plugin<Marked> = new Plugin<Marked>({
  state: {
    init: () => ({ marks: [], current: -1, set: DecorationSet.empty }),
    apply(tr, old) {
      const next = tr.getMeta(changeMarks) as Partial<Marked> | undefined;
      if (!next && (!tr.docChanged || !old.marks.length)) return old;
      let { marks } = old;
      let isHit = false;
      tr.steps.forEach((step, index) => {
        const edits: Edit[] = [];
        tr.mapping.maps[index].forEach((from, to, newFrom, newTo) => edits.push({ from, to, newFrom, newTo }));
        // A formula with another text has the same size.
        if (step instanceof AttrStep && step.attr === "value") {
          const { pos } = step;
          edits.push({ from: pos, to: pos + 1, newFrom: pos, newTo: pos + 1 });
        }
        const mapped = mapMarks(marks, edits);
        marks = mapped.marks;
        isHit ||= mapped.isHit;
      });
      // Drawing thousands of marks anew for every letter would take too long.
      if (!next && !isHit) return { ...old, marks, set: old.set.map(tr.mapping, tr.doc) };
      const shown = { marks, current: old.current, ...next };
      return { ...shown, set: DecorationSet.create(tr.doc, shown.marks.flatMap((mark) => draw(tr.doc, mark, shown.current))) };
    },
  },
  props: {
    decorations(state) {
      return this.getState(state)?.set;
    },
  },
});

function draw(doc: Node, mark: Mark, current: number): Decoration[] {
  const { from, to, isBlock, isCaption } = mark;
  const name = classOf(mark, current);
  if (!name || to > doc.content.size) return [];
  if (isBlock) return [Decoration.node(from, to, { class: isCaption ? `caption-${name}` : name })];
  return from < to ? [Decoration.inline(from, to, { class: name })] : [];
}

/** How the text is drawn, and copied for programs that take formatted text. */
function looks(env: Env): Pick<EditorProps, "nodeViews" | "clipboardSerializer"> {
  const drawn = DOMSerializer.fromSchema(schema);
  return {
    nodeViews: nodeViews(env),
    clipboardSerializer: env.hasLineBreaks ? drawn : new DOMSerializer({ ...drawn.nodes, soft_break: breakAsSpace }, drawn.marks),
  };
}

export class Visual {
  readonly view: EditorView;
  readonly handles: Handles;
  private readonly env: Env;
  private readonly stop: (() => void)[] = [];
  private wasAlone = false;
  private hasLineBreaks: boolean;

  constructor(doc: Node, options: VisualOptions) {
    const { env, scroller, isEditable } = options;
    this.env = env;
    this.hasLineBreaks = env.hasLineBreaks;
    const copy = () => copySelection(this.view);
    const handleKeys = keydownHandler(keys(env));
    const plugins = [
      slashMenu({ ...options, edit: editNode }),
      markdownInput,
      new Plugin({ props: { handleKeyDown: (view, event) => this.key(view, event, handleKeys) } }),
      history({ newGroupDelay: 500 }),
      clipboard(env),
      tableEditing(),
      gapCursor(),
      regularTables,
      linksFollowText,
      highlighting,
      selectedBlocks,
      openCode,
      changeMarks,
      emojis,
      finder,
      ...(isEditable ? [placeholders(env), selectionToolbar(env, copy, options.addNote)] : []),
      new Plugin({ filterTransaction: ({ docChanged, doc: next, before }) => !docChanged || !isMisplaced(next, before) }),
    ];
    this.view = new EditorView(scroller.querySelector(".page"), {
      state: EditorState.create({ doc, plugins }),
      editable: () => isEditable,
      ...looks(env),
      attributes: { class: "document", role: "textbox", "aria-multiline": "true", tabindex: "0", spellcheck: "false" },
      scrollMargin: 60,
      scrollThreshold: 40,
      dispatchTransaction: (tr) => {
        const { view } = this;
        const isAlone = Boolean(tr.getMeta(ALONE));
        if (tr.docChanged && (isAlone || this.wasAlone)) closeHistory(tr);
        if (tr.docChanged) this.wasAlone = isAlone;
        const state = view.state.apply(tr);
        // Input methods must not write into selected blocks.
        const isSelecting = state.selection instanceof BlockSelection;
        const canWrite = String(isEditable && !isSelecting);
        const isSwitched = view.dom.contentEditable !== canWrite;
        const hadFocus = document.activeElement === view.dom;
        view.dom.contentEditable = canWrite;
        view.dom.classList.toggle("selecting", isSelecting);
        view.updateState(state);
        if (view.dom.contentEditable !== canWrite) view.dom.contentEditable = canWrite;
        if (isSwitched && hadFocus) {
          if (isSelecting) {
            view.dom.focus({ preventScroll: true });
            getSelection()?.removeAllRanges();
          } else view.focus();
        }
        if (tr.docChanged) options.onChange(state.doc);
        options.onSelection();
      },
      handleClickOn: (view, _position, node, at, event) => {
        if (node.type !== nodes.footnote_reference) return false;
        event.preventDefault();
        const label = CSS.escape(node.attrs.label as string);
        view.dom.querySelector(`.footnote[data-label="${label}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
        return at >= 0;
      },
      handleClick: (view, _, event) => {
        const link = (event.target as HTMLElement).closest?.("a[href]");
        if (!link || event.button !== 0) return false;
        // As in Notion, a click opens. With text selected or on a phone, the cursor goes there.
        if (!view.state.selection.empty || event.altKey) return false;
        event.preventDefault();
        env.open(link.getAttribute("href") ?? "");
        return true;
      },
      handleDOMEvents: {
        // The browser would leave the page.
        click: (_, event) => {
          if ((event.target as HTMLElement).closest?.("a[href]")) event.preventDefault();
          return false;
        },
        cut: (view, event) => {
          if (!(view.state.selection instanceof BlockSelection)) return false;
          document.execCommand("copy");
          event.preventDefault();
          deleteBlocks(view.state, view.dispatch, view);
          return true;
        },
      },
    });
    this.handles = new Handles(this.view, env, scroller, copy);
    if (isEditable) new TableControls(this.view, env, scroller);
    this.stop.push(linkCard(this.view, env));
    this.selectWithMouse(scroller);
    const store = (event: Event) => void storeImages(this.view, env, (event as CustomEvent<string[]>).detail);
    window.addEventListener("store-images", store);
    this.stop.push(() => window.removeEventListener("store-images", store));
  }

  /** Draws the text again if the setting for single line breaks changed. */
  showLineBreaks(): void {
    if (this.hasLineBreaks === this.env.hasLineBreaks) return;
    this.hasLineBreaks = this.env.hasLineBreaks;
    this.view.setProps(looks(this.env));
  }

  destroy(): void {
    this.stop.forEach((stop) => stop());
    this.view.destroy();
  }

  private key(view: EditorView, event: KeyboardEvent, handle: (view: EditorView, event: KeyboardEvent) => boolean): boolean {
    if (event.isComposing || view.composing) return false;
    if (!view.editable) return false;
    this.handles.hide();
    // Digits and letters have other names in Korean and with Alt.
    const { code } = event;
    if (isMod(event) && (event.altKey || event.shiftKey || !/^[a-z\d/]$/i.test(event.key))) {
      const name = /^(?:Key|Digit)(.)$/.exec(code)?.[1].toLowerCase();
      if (name) {
        const { shiftKey, altKey, metaKey, ctrlKey } = event;
        const copy = new KeyboardEvent("keydown", { key: name, code, shiftKey, altKey, metaKey, ctrlKey });
        if (handle(view, copy)) return true;
      }
    }
    if (handle(view, event)) return true;
    if (!(view.state.selection instanceof BlockSelection)) return false;
    if (event.key === "/" || code === "Slash") {
      openMenu(blockItems(view, this.env, () => copySelection(view)), rectOfTarget(view));
      return true;
    }
    // Letters must not replace whole blocks.
    return event.key.length === 1 && !event.metaKey && !event.ctrlKey;
  }

  /** Dragging from the margin selects blocks. */
  private selectWithMouse(scroller: HTMLElement): void {
    const { view } = this;
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || event.pointerType === "touch") return;
      const target = event.target as HTMLElement;
      if (event.shiftKey && view.dom.contains(target) && view.state.selection instanceof BlockSelection) {
        event.preventDefault();
        this.extendTo(event);
        return;
      }
      if (isMod(event) && event.shiftKey && view.dom.contains(target)) {
        const path = this.handles.pathNear(event.clientX, event.clientY);
        if (path) {
          event.preventDefault();
          view.dispatch(view.state.tr.setSelection(BlockSelection.create(view.state.doc, parentOf(path), lastOf(path))));
          view.dom.focus({ preventScroll: true });
        }
        return;
      }
      const isMargin = target === scroller || target.className === "page" || target === view.dom;
      if (!isMargin) return;
      const box = view.dom.getBoundingClientRect();
      const style = getComputedStyle(view.dom);
      const isBeside =
        event.clientX < box.left + Number.parseFloat(style.paddingLeft) ||
        event.clientX > box.right - Number.parseFloat(style.paddingRight);
      const bottom = view.dom.lastElementChild?.getBoundingClientRect().bottom ?? box.top;
      if (!isBeside && event.clientY <= bottom) return;
      event.preventDefault();
      const startY = event.clientY + scroller.scrollTop;
      let isMoved = false;
      const move = (next: PointerEvent) => {
        if (!isMoved && Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < 5) return;
        isMoved = true;
        this.selectBetween(startY - scroller.scrollTop, next.clientY);
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        if (isMoved) return;
        if (event.clientY > bottom) this.writeAtEnd();
        else if (view.state.selection instanceof BlockSelection) clearSelection(view.state, view.dispatch, view);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    };
    scroller.addEventListener("pointerdown", down);
    this.stop.push(() => scroller.removeEventListener("pointerdown", down));
  }

  private extendTo(event: PointerEvent): void {
    const { view } = this;
    const { state } = view;
    const { parent, first } = state.selection as BlockSelection;
    const path = this.handles.pathNear(event.clientX, event.clientY);
    if (!path) return;
    const isSame = path.length > parent.length && parent.every((index, depth) => path[depth] === index);
    if (isSame) view.dispatch(state.tr.setSelection(BlockSelection.create(state.doc, parent, first, path[parent.length])));
  }

  private selectBetween(a: number, b: number): void {
    const { view } = this;
    const { doc, tr } = view.state;
    const top = Math.min(a, b);
    const bottom = Math.max(a, b);
    const hit = blocksIn(doc).flatMap((_, index) => {
      const rect = elementOf(view, [index])?.getBoundingClientRect();
      return rect && rect.bottom > top && rect.top < bottom ? [index] : [];
    });
    if (!hit.length) return;
    const [first, last] = [hit[0], hit[hit.length - 1]];
    view.dispatch(tr.setSelection(a <= b ? BlockSelection.create(doc, [], first, last) : BlockSelection.create(doc, [], last, first)));
    view.dom.focus({ preventScroll: true });
  }

  /** A press below the text goes on writing there. */
  private writeAtEnd(): void {
    const { view } = this;
    if (!view.editable) return;
    const { tr, doc } = view.state;
    const last = doc.lastChild;
    if (last?.type !== nodes.paragraph || last.content.size) {
      tr.insert(doc.content.size, nodes.paragraph.create()).setMeta("addToHistory", false);
    }
    view.dispatch(tr.setSelection(Selection.atEnd(tr.doc)).scrollIntoView());
    view.focus();
  }
}
