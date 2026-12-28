import { type PluginFilePanelProps, useWorkspaceLayout } from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import { Platform, type View } from "react-native";
import { z } from "zod";

const keyMessage = z.object({
  type: z.enum(["keydown", "keyup"]),
  key: z.string(),
  code: z.string(),
  metaKey: z.boolean(),
  ctrlKey: z.boolean(),
  altKey: z.boolean(),
  shiftKey: z.boolean(),
  repeat: z.boolean(),
  /** The frame lost the focus while the key was down. */
  isLost: z.boolean().optional(),
});

/** What the web has and phones do not. */
interface Web {
  document: { activeElement: unknown; hasFocus(): boolean };
  KeyboardEvent: new (type: string, options: object) => object;
  dispatchEvent(event: object): void;
}
interface Element {
  querySelector(selector: string): { dispatchEvent(event: object): void; blur(): void } | null;
}

/**
 * Paseo does not see keys that are pressed in a frame. This repeats those that the frame has no
 * use for, see viewer/keys.ts, at the place of the frame. `ref` belongs to a view around it.
 * A click in the frame makes its pane the active one.
 */
export function useAppKeys({ tab, workspaceId }: Pick<PluginFilePanelProps, "tab" | "workspaceId">) {
  const layout = useWorkspaceLayout(workspaceId);
  const ref = useRef<View>(null);
  /** Modifiers that Paseo believes to be down, by their place on the keyboard. */
  const held = useRef(new Map<string, string>());
  // A key can close the tab, and nobody would hear anymore that the modifiers go up.
  useEffect(
    () => () => {
      const web = globalThis as unknown as Web;
      for (const [code, key] of held.current) web.dispatchEvent(new web.KeyboardEvent("keyup", { key, code }));
    },
    [],
  );
  /** Tells whether the message was a key. */
  const receive = (value: unknown): boolean => {
    if ((value as { type?: unknown } | null)?.type === "pressed") {
      const { panes, focusedTabId } = layout.get();
      // The Explorer never has the focus.
      const isMain = panes.some(({ kind, tabIds }) => kind === "main" && tabIds.includes(tab.id));
      if (isMain && focusedTabId !== tab.id) layout.focus(tab.id);
      return true;
    }
    const message = keyMessage.safeParse(value).data;
    if (!message) return false;
    if (Platform.OS !== "web") return true;
    const { type, isLost, ...key } = message;
    const { document, KeyboardEvent } = globalThis as unknown as Web;
    const frame = (ref.current as unknown as Element | null)?.querySelector("iframe");
    if (!frame) return true;
    const isFocused = document.activeElement === frame;
    if (isLost) held.current.delete(message.code);
    // Only somebody who works in the frame can press keys there, and nothing there types for them.
    if (type === "keydown" && !(isFocused && (key.metaKey || key.ctrlKey || key.altKey))) return true;
    // Paseo has the focus now and sees by itself when the key goes up.
    if (isLost && !isFocused && document.hasFocus()) return true;
    if (type === "keyup") held.current.delete(key.code);
    else if (["Meta", "Control", "Alt", "Shift"].includes(key.key)) held.current.set(key.code, key.key);
    const before = layout.get().focusedTabId;
    frame.dispatchEvent(new KeyboardEvent(type, { ...key, bubbles: true, cancelable: true }));
    // The key went on to another tab. What is typed next must not end up in this one.
    if (before === tab.id && layout.get().focusedTabId !== tab.id && document.activeElement === frame) frame.blur();
    return true;
  };
  return { ref, receive };
}
