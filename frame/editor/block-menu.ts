import type { Command } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { schema } from "../markdown/schema";
import { blockAt, isContainer, kindOf } from "./blocks";
import { targetOf } from "./block-selection";
import { deleteBlocks, duplicateBlocks, moveBlocks, toggleAll } from "./commands";
import { isMac, isTouch, type MenuItem } from "../../viewer/dom";
import type { Env } from "./env";
import { currentKind, kindItems } from "./kinds";
import { type cellPlace, tableItems } from "./table";

const MOD = isMac ? "⌘" : "Ctrl+";
const SHIFT = isMac ? "⇧" : "Shift+";

/** What can be done with the selected blocks. */
export function blockItems(view: EditorView, env: Env, copy: () => void, cell?: ReturnType<typeof cellPlace>): MenuItem[] {
  const { state } = view;
  const target = targetOf(state);
  if (!target) return [];
  const block = blockAt(state.doc, [...target.parent, target.from]);
  const run = (command: Command) => {
    command(view.state, view.dispatch, view);
    // On a phone, that would open the keyboard. If it was open, closing the menu brings it back.
    if (!isTouch) view.focus();
  };
  const canTurn = kindOf(block) !== null;
  const items: MenuItem[] = [];
  if (canTurn) {
    items.push({
      id: "turn",
      icon: "turn",
      label: env.t("turnInto"),
      items: () => kindItems(env, run, currentKind(view.state)),
    });
  }
  items.push(
    { id: "copy", icon: "copy", label: env.t("copy"), hint: `${MOD}C`, run: copy },
    { id: "duplicate", icon: "duplicate", label: env.t("duplicate"), hint: `${MOD}D`, run: () => run(duplicateBlocks) },
    { id: "up", icon: "up", label: env.t("moveUp"), hint: `${MOD}${SHIFT}↑`, run: () => run(moveBlocks(-1)) },
    { id: "down", icon: "down", label: env.t("moveDown"), hint: `${MOD}${SHIFT}↓`, run: () => run(moveBlocks(1)) },
  );
  if (block.node.type === schema.nodes.toggle && isContainer(block.node)) {
    items.push({ id: "toggles", icon: "toggle", label: env.t("toggleAll"), run: () => run(toggleAll) });
  }
  items.push(...tableItems(view, env, run, cell ?? undefined));
  items.push({
    id: "delete",
    icon: "trash",
    label: env.t("delete"),
    hint: isMac ? "⌫" : "Del",
    group: " ",
    isDanger: true,
    run: () => run(deleteBlocks),
  });
  return items;
}
