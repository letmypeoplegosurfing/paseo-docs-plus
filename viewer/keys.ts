import { isMac } from "./dom";

type Key = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing" | "keyCode">;

const MODIFIERS = ["Meta", "Control", "Alt", "Shift"];
/** Keys that move the cursor in a text or change it. */
const TEXT_KEYS = /^(?:Arrow(?:Up|Down|Left|Right)|Home|End|PageUp|PageDown|Backspace|Delete|Enter)$/;

/** The letter on a key. Keyboards for Korean and others have no Latin letters. */
export const letterOf = ({ key, code }: Pick<Key, "key" | "code">) =>
  (/^[a-z]$/i.test(key) ? key : code.replace(/^Key/, "")).toLowerCase();

/** Copy, paste and the like mean the document, wherever the focus is. */
function isEditingKey(event: Key, mac: boolean): boolean {
  if (!(mac ? event.metaKey : event.ctrlKey)) return false;
  const letter = letterOf(event);
  if (letter === "v" || letter === "z") return true;
  if (event.shiftKey || event.altKey) return false;
  return "acx".includes(letter) || (letter === "y" && !mac);
}

/** Keys that the menu of the app or the system reacts to, but only if no page does. */
function isMenuKey(event: Key, mac: boolean): boolean {
  if (!(mac ? event.metaKey : event.ctrlKey)) return false;
  const letter = letterOf(event);
  if (mac && event.ctrlKey) return letter === "f";
  if (letter === "i") return mac ? event.altKey : event.shiftKey;
  if (mac && (letter === "h" || event.code === "Backquote")) return true;
  if (event.altKey) return false;
  if (letter === "r") return true;
  if (letter === "n") return event.shiftKey;
  return !event.shiftKey && (letter === "m" || (mac && letter === "q"));
}

/** Keys that every text on this system knows, although nobody bound them. */
function isTextKey(event: Key, mac: boolean): boolean {
  const { key, metaKey, ctrlKey, altKey } = event;
  // Paseo moves tabs with these.
  if (TEXT_KEYS.test(key)) return !(mac && metaKey && altKey && key.startsWith("Arrow"));
  if (!mac || metaKey) return false;
  // Option writes symbols such as ø, and Control has the keys of Emacs.
  if (altKey && !ctrlKey) return key.length === 1 || key === "Dead";
  return ctrlKey && !altKey && "abdefhknoptvy".includes(letterOf(event));
}

/** An input method is still at work on the last syllable. */
const isUnfinished = (event: Key) => event.isComposing || event.keyCode === 229;

/**
 * Whether a key is a shortcut although the last syllable is not finished. In Korean it never is
 * when someone stops typing, because the next letter could still belong to it.
 */
export function isShortcutInSyllable(event: Key, { mac, isEditor, isAltGr }: { mac: boolean; isEditor: boolean; isAltGr: boolean }): boolean {
  const { key, code, metaKey, ctrlKey } = event;
  if (!isUnfinished(event) || !(ctrlKey || (mac && metaKey)) || isAltGr) return false;
  // The input method used it, or does not say which key it was.
  if (!code || key === "Process" || key === "Unidentified" || MODIFIERS.includes(key)) return false;
  // Japanese and Chinese are converted with Control and other keys.
  if (mac && !metaKey) return /^(?:Tab|Backquote|Digit\d)$/.test(code);
  if (key === "Enter") return true;
  // Only the editors undo by themselves. The rest of these keys do what they always do.
  if (letterOf(event) === "z" || (letterOf(event) === "y" && !mac)) return isEditor;
  return !isEditingKey(event, mac) && !isMenuKey(event, mac) && !isTextKey(event, mac);
}

/**
 * Whether Paseo should get a key that the document did not use. Everything with Cmd, Ctrl or Alt
 * is passed on, because users and plugins can choose such keys freely.
 */
export function isForApp(event: Key, { mac, inText, isAltGr }: { mac: boolean; inText: boolean; isAltGr: boolean }): boolean {
  if (!event.metaKey && !event.ctrlKey && !event.altKey) return false;
  if (event.key === "Process" || isAltGr) return false;
  if (isUnfinished(event)) return MODIFIERS.includes(event.key) && (event.metaKey || event.ctrlKey);
  if (MODIFIERS.includes(event.key)) return true;
  if (isEditingKey(event, mac) || isMenuKey(event, mac)) return false;
  return !(inText && isTextKey(event, mac));
}

/** Longer than the editors take to read a finished syllable, and too short to notice. */
const PAUSE = 30;

/**
 * Editors and Paseo ignore keys that are pressed before the last syllable is finished. If such a
 * key is a shortcut, this finishes the syllable and then presses the key again. Call it before
 * anything else listens to keys.
 */
export function finishSyllables(): void {
  let isOpen = false;
  let waiting: { code: string; timer: number; isBlurred: boolean; releases: KeyboardEvent[] } | undefined;

  const press = (event: KeyboardEvent) => {
    const { type, key, code, location, repeat, metaKey, ctrlKey, altKey, shiftKey } = event;
    // All keys have the same number while a syllable is open. The source view goes by numbers.
    const keyCode = event.keyCode !== 229 ? event.keyCode : (/^(?:Key|Digit)(.)$/.exec(code)?.[1].charCodeAt(0) ?? 0);
    const options = { key, code, keyCode, location, repeat, metaKey, ctrlKey, altKey, shiftKey, bubbles: true, cancelable: true };
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, options));
  };
  const end = () => {
    const releases = waiting?.releases ?? [];
    waiting = undefined;
    releases.forEach(press);
  };
  const finish = (event: KeyboardEvent) => {
    if (!waiting) return;
    const field = document.activeElement as HTMLElement | null;
    // Nothing else ends a syllable for the page and the input method alike.
    waiting.isBlurred = isOpen;
    if (isOpen) field?.blur();
    waiting.timer = window.setTimeout(() => {
      if (document.activeElement === document.body) field?.focus({ preventScroll: true });
      press(event);
      end();
    }, PAUSE);
  };

  addEventListener("compositionstart", () => (isOpen = true), true);
  addEventListener("compositionend", () => (isOpen = false), true);
  addEventListener("keydown", (event) => {
    if (!event.isTrusted) return;
    const isAgain = waiting?.code === event.code;
    // Chrome on a Mac sends the key a second time if the input method finished the syllable for it.
    if (waiting && isAgain && !isUnfinished(event) && !waiting.isBlurred) {
      clearTimeout(waiting.timer);
      return end();
    }
    const isEditor = (event.target as HTMLElement).isContentEditable;
    if (!isAgain && !isShortcutInSyllable(event, { mac: isMac, isEditor, isAltGr: event.getModifierState("AltGraph") })) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    waiting ??= { code: event.code, timer: window.setTimeout(() => finish(event), PAUSE), isBlurred: false, releases: [] };
  }, true);
  addEventListener("keyup", (event) => {
    if (!waiting || !event.isTrusted || !MODIFIERS.includes(event.key)) return;
    // Paseo has to hear of the key first.
    event.stopImmediatePropagation();
    waiting.releases.push(event);
  }, true);
}

/**
 * The page is in a frame of its own, so Paseo does not see its keys. This hands on those that are
 * not for the document, see `useAppKeys`. Call it after everything else that listens to keys.
 */
export function forwardKeys(post: (message: Record<string, unknown>) => void, before = () => {}): void {
  /** What Paseo believes to be held down. */
  const held = new Map<string, string>();
  const send = (type: string, event: Key & { repeat: boolean }, more = {}) => {
    const { key, code, metaKey, ctrlKey, altKey, shiftKey, repeat } = event;
    post({ type, key, code, metaKey, ctrlKey, altKey, shiftKey, repeat, ...more });
  };
  addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    const inText = Boolean((event.target as Element).closest?.("input, textarea, [contenteditable]"));
    if (!isForApp(event, { mac: isMac, inText, isAltGr: event.getModifierState("AltGraph") })) return;
    if (MODIFIERS.includes(event.key)) held.set(event.code, event.key);
    // The answer of the app would come too late to keep the browser from acting as well.
    else event.preventDefault();
    before();
    send("keydown", event);
  });
  addEventListener("keyup", (event) => {
    if (held.delete(event.code)) send("keyup", event);
  });
  // Paseo does not see clicks either, and its keys work on the pane that was clicked last.
  addEventListener("pointerdown", () => post({ type: "pressed" }), true);
  addEventListener("blur", () => {
    for (const [code, key] of held) post({ type: "keyup", key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isLost: true });
    held.clear();
  });
}
