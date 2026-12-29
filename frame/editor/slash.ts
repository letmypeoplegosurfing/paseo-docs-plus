import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { CALLOUTS, schema } from "../markdown/schema";
import { moveBlocks, deleteBlocks, duplicateBlocks, turnInto } from "./commands";
import { Menu, type MenuItem, openPopup } from "../../viewer/dom";
import type { Env } from "./env";
import { emptyTable, insertAtCursor, KINDS } from "./kinds";
import { CALLOUT_ICONS } from "./node-views";
import { fits } from "./search-words";

const { nodes } = schema;
const MAX_RECENT = 4;

export interface SlashOptions {
  env: Env;
  recent: string[];
  onRecent(ids: string[]): void;
  pickImage(): void;
  edit(view: EditorView, position: number): void;
}

interface Active {
  /** The position of the slash. */
  from: number;
}
const key = new PluginKey<Active | null>("slash-menu");

function itemsOf(view: EditorView, options: SlashOptions): MenuItem[] {
  const { env } = options;
  const run = (command: ReturnType<typeof turnInto>) => () => void command(view.state, view.dispatch, view);
  const insert = env.t("groupBlocks");
  const editNew = () => {
    const { from } = view.state.selection;
    // The view of the new node exists after this event.
    setTimeout(() => options.edit(view, from));
  };
  const text = view.state.selection.$from.parent;
  const inline = env.t("groupInline");
  return [
    ...KINDS.map(({ kind, icon, hint, words }) => ({
      id: kind as string,
      icon,
      hint,
      words,
      group: insert,
      label: env.t(`kind_${kind}`),
      run: () => {
        run(turnInto(kind))();
        if (kind === "math") editNew();
      },
    })),
    {
      id: "table",
      icon: "table",
      label: env.t("table"),
      words: "table grid 표 테이블",
      group: insert,
      run: run(insertAtCursor(() => emptyTable())),
    },
    {
      id: "image",
      icon: "image",
      label: env.t("image"),
      words: "image picture photo 이미지 그림 사진",
      group: insert,
      run: () => options.pickImage(),
    },
    {
      id: "divider",
      icon: "divider",
      hint: "---",
      label: env.t("divider"),
      words: "divider line rule hr div 구분선 줄 가로선",
      group: insert,
      run: run(insertAtCursor(() => nodes.horizontal_rule.create(), false)),
    },
    {
      id: "diagram",
      icon: "diagram",
      label: env.t("diagram"),
      words: "mermaid diagram flowchart 다이어그램 순서도 머메이드",
      group: insert,
      run: run((state, dispatch) =>
        insertAtCursor(() => nodes.code_block.create({ info: "mermaid" }, schema.text("graph LR\n  A --> B")))(state, dispatch),
      ),
    },
    ...CALLOUTS.map((kind) => ({
      id: `callout-${kind}`,
      icon: CALLOUT_ICONS[kind],
      label: env.t(`callout${kind}`),
      words: `${kind} callout 콜아웃`,
      group: env.t("kind_callout"),
      run: run(turnInto("callout", { kind })),
    })),
    ...(text.type.contentMatch.matchType(nodes.math_inline)
      ? [
          {
            id: "math-inline",
            icon: "power" as const,
            hint: "$x$",
            label: env.t("formulaInline"),
            words: "inline equation math 인라인 수식",
            group: inline,
            run: () => {
              const { tr, selection } = view.state;
              view.dispatch(tr.replaceSelectionWith(nodes.math_inline.create()));
              setTimeout(() => options.edit(view, selection.from));
            },
          },
        ]
      : []),
    ...KINDS.map(({ kind, icon, words }) => ({
      id: `turn-${kind}`,
      icon,
      label: env.t("turnIntoKind", { kind: env.t(`kind_${kind}`) }),
      words: words.split(" ").flatMap((word) => [`turn${word}`, `turninto${word}`, `전환${word}`]).join(" "),
      group: env.t("turnInto"),
      run: run(turnInto(kind)),
    })),
    {
      id: "duplicate",
      icon: "duplicate",
      label: env.t("duplicate"),
      words: "duplicate copy 복제",
      group: env.t("groupActions"),
      run: run(duplicateBlocks),
    },
    {
      id: "up",
      icon: "up",
      label: env.t("moveUp"),
      words: "move up 위로 이동",
      group: env.t("groupActions"),
      run: run(moveBlocks(-1)),
    },
    {
      id: "down",
      icon: "down",
      label: env.t("moveDown"),
      words: "move down 아래로 이동",
      group: env.t("groupActions"),
      run: run(moveBlocks(1)),
    },
    {
      id: "delete",
      icon: "trash",
      label: env.t("delete"),
      words: "delete remove 삭제 지우기",
      group: env.t("groupActions"),
      run: run(deleteBlocks),
    },
  ];
}

/** The menu that opens with a slash and shows what fits the letters after it. */
export function slashMenu(options: SlashOptions): Plugin<Active | null> {
  const recent = [...options.recent];
  let menu: Menu | null = null;
  let popup: ReturnType<typeof openPopup> | null = null;
  let query = "";
  let isChosen = false;

  const close = (view: EditorView) => {
    popup?.close();
    popup = null;
    menu = null;
    if (key.getState(view.state)) view.dispatch(view.state.tr.setMeta(key, "close"));
  };
  const show = (view: EditorView) => {
    if (!menu) return;
    const all = itemsOf(view, options);
    if (!query) {
      const known = recent.flatMap((id) => all.filter((item) => item.id === id));
      const usual = all.filter(({ id }) => !id.startsWith("turn-"));
      menu.show([...known.map((item) => ({ ...item, group: options.env.t("recent") })), ...usual]);
      return;
    }
    const scored = all
      .map((item) => ({ item, score: fits(query, [item.label, item.id, ...(item.words ?? "").split(" ")]) }))
      .filter(({ score }) => score > 0);
    scored.sort((a, b) => b.score - a.score);
    menu.show(scored.map(({ item }) => ({ ...item, group: undefined })), options.env.t("noResults"));
  };
  const choose = (view: EditorView, item: MenuItem) => {
    const active = key.getState(view.state);
    if (!active) return;
    const { tr, selection } = view.state;
    view.dispatch(tr.delete(active.from, selection.from).setMeta(key, "close"));
    popup?.close();
    recent.splice(0, recent.length, ...[item.id, ...recent.filter((id) => id !== item.id)].slice(0, MAX_RECENT));
    options.onRecent([...recent]);
    view.focus();
    item.run?.();
  };

  return new Plugin<Active | null>({
    key,
    state: {
      init: () => null,
      apply(tr, active, _, state) {
        const meta = tr.getMeta(key) as Active | "close" | undefined;
        if (meta === "close") return null;
        if (meta) return meta;
        if (!active) return null;
        const from = tr.mapping.map(active.from, 1);
        const { selection } = state;
        const isHere =
          selection instanceof TextSelection &&
          selection.empty &&
          selection.from > from &&
          selection.$from.start() <= from &&
          state.doc.textBetween(from, from + 1) === "/";
        return isHere ? { from } : null;
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (text !== "/" || !view.editable) return false;
        const $from = view.state.doc.resolve(from);
        if ($from.parent.type.spec.code) return false;
        const before = $from.parent.textBetween(0, $from.parentOffset, null, "\ufffc");
        if (before && !/\s$/.test(before)) return false;
        view.dispatch(view.state.tr.insertText("/", from, to).setMeta(key, { from }));
        return true;
      },
      handleDOMEvents: {
        keydown(view, event) {
          if (!menu || !key.getState(view.state)) return false;
          // Enter ends the syllable first. The choice follows when it is in the text.
          if (view.composing || event.isComposing || event.keyCode === 229) {
            isChosen = event.key === "Enter" || event.code === "Enter";
            return isChosen;
          }
          if (event.key === "Escape") {
            close(view);
            event.preventDefault();
            return true;
          }
          if (event.key === "Enter" && !menu.size) return false;
          if (!event.metaKey && !event.ctrlKey && menu.key(event.key)) {
            event.preventDefault();
            return true;
          }
          return false;
        },
        beforeinput(_, event) {
          if (!isChosen || event.inputType !== "insertParagraph") return false;
          event.preventDefault();
          return true;
        },
        compositionend(view) {
          if (!isChosen) return false;
          setTimeout(() => {
            isChosen = false;
            menu?.key("Enter");
            if (view.isDestroyed) popup?.close();
          }, 10);
          return false;
        },
        blur(view) {
          // A press on the menu does not take the focus.
          setTimeout(() => !view.isDestroyed && !view.hasFocus() && close(view), 100);
          return false;
        },
      },
    },
    view: () => ({
      update(view) {
        const active = key.getState(view.state);
        if (!active) {
          popup?.close();
          return;
        }
        const next = view.state.doc.textBetween(active.from + 1, view.state.selection.from, null, "\ufffc");
        const isNew = !menu;
        if (!menu) {
          menu = new Menu((item) => choose(view, item));
          const { from } = active;
          popup = openPopup(menu.element, () => rectAt(view, from), {
            onClose: () => {
              menu = null;
              popup = null;
              if (key.getState(view.state)) view.dispatch(view.state.tr.setMeta(key, "close"));
            },
          });
        }
        if (isNew || next !== query) {
          query = next;
          show(view);
          // Someone who writes on does not look for a block.
          if (!menu?.size && (query.length > 12 || /\s$/.test(query))) close(view);
        }
      },
      destroy: () => popup?.close(),
    }),
  });
}

export function rectAt(view: EditorView, position: number): DOMRect | null {
  if (view.isDestroyed || position > view.state.doc.content.size) return null;
  const { left, top, bottom } = view.coordsAtPos(position);
  return new DOMRect(left, top, 1, bottom - top);
}

export const isSlashOpen = (view: EditorView) => Boolean(key.getState(view.state));
