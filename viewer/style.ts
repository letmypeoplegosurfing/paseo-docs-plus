/**
 * The page sets the colors: --surface, --raised, --text, --muted, --line, --accent and
 * --on-accent. Marks lie on documents, which are white in dark themes too.
 */
const CSS_TEXT = `
.changes { display: inline-flex; align-items: center; }
.changes[hidden] { display: none; }
#bar .changes button { color: var(--added); }
.changes .place { font-variant-numeric: tabular-nums; }
:root { --added: #1f9d57; --moved: #4d74f0; --deleted: #e0483e; }
.rail { position: absolute; top: 0; bottom: 0; width: 8px; pointer-events: none; z-index: 2; }
.rail button { all: unset; box-sizing: border-box; position: absolute; right: 0; width: 8px; height: 3px;
  border-radius: 1px; background: var(--added); cursor: pointer; pointer-events: auto; }
.rail button::after { content: ""; position: absolute; inset: -2px 0; }
.rail button.moved { background: var(--moved); }
.rail button.deleted { background: var(--deleted); }
.rail button.current { width: 12px; height: 5px; outline: 1px solid var(--text); }
.old-mark { all: unset; position: absolute; width: 3px; border-radius: 2px; background: var(--deleted);
  cursor: pointer; pointer-events: auto; z-index: 1; }
.old-mark.moved { background: var(--moved); }
.old-mark::after { content: ""; position: absolute; inset: -2px -4px; }
.old-mark:hover, .old-mark:focus-visible { box-shadow: 0 0 0 2px rgba(224, 72, 62, 0.35); }
@media (pointer: coarse) { .old-mark::after { inset: -10px -12px; } }
@media (pointer: coarse) { #bar .changes button, #bar .add-note { min-width: 36px; height: 32px; } }
.change-popup { position: fixed; box-sizing: border-box; max-width: min(440px, calc(100vw - 16px)); max-height: 45vh;
  overflow: auto; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); z-index: 10;
  font: 13px/1.5 system-ui, sans-serif; color: var(--text); background: var(--surface);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25); }
.change-popup .title { font-size: 11px; color: var(--muted); }
.change-popup .old-text { white-space: pre-wrap; overflow-wrap: anywhere; user-select: text;
  text-decoration: line-through; text-decoration-color: var(--deleted); }
.change-popup button { all: unset; padding: 4px 0; color: var(--accent); cursor: pointer; }
.change-popup button:focus-visible { text-decoration: underline; }
.near-selection { position: fixed; z-index: 9; padding: 6px 12px; border: 0; border-radius: 14px; cursor: pointer;
  font: 12px system-ui, sans-serif; color: var(--on-accent); background: var(--accent);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3); }
.near-selection[hidden] { display: none; }
.note-form { flex: none; box-sizing: border-box; padding: 10px 12px; border-top: 1px solid var(--line);
  font: 13px/1.5 system-ui, sans-serif; color: var(--text); background: var(--surface); }
.note-place { font-size: 11px; color: var(--muted); }
.note-form .quote { max-height: 3em; margin: 2px 0 6px; padding-left: 8px; overflow: hidden; white-space: pre-line;
  border-left: 3px solid var(--line); color: var(--muted); }
.note-form .quote[hidden] { display: none; }
.note-form textarea { display: block; width: 100%; box-sizing: border-box; padding: 6px 8px; resize: vertical;
  border: 1px solid var(--line); border-radius: 6px; font: inherit; color: var(--text); background: var(--raised); }
/* Phones zoom in on smaller fields. */
@media (pointer: coarse) { .note-form textarea { font-size: 16px; } .note-form button { min-height: 40px; } }
.note-form textarea:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
.note-buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
.note-buttons button { padding: 5px 14px; border: 0; border-radius: 6px; font: inherit; cursor: pointer;
  color: var(--text); background: var(--raised); }
.note-buttons button.main { color: var(--on-accent); background: var(--accent); }
`;

let isAdded = false;
export function addStyle(): void {
  if (isAdded) return;
  isAdded = true;
  const style = document.createElement("style");
  style.textContent = CSS_TEXT;
  document.head.append(style);
}

/** An element with a class, its text and its children. */
export function element<Name extends keyof HTMLElementTagNameMap>(
  name: Name,
  className: string,
  ...content: (string | Node)[]
): HTMLElementTagNameMap[Name] {
  const node = document.createElement(name);
  node.className = className;
  node.append(...content);
  return node;
}

export function button(className: string, label: string, text: string, onClick: () => void): HTMLButtonElement {
  const node = element("button", className, text);
  node.type = "button";
  node.title = label;
  node.setAttribute("aria-label", label);
  node.onclick = onClick;
  return node;
}
