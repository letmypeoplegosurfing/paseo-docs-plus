/**
 * The page sets the colors of the theme by their names, such as --surface0, and `data-scheme` on
 * the root. Marks lie on documents, which are white in dark themes too.
 */
const CSS_TEXT = `
:root {
  --sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans CJK KR", "Noto Sans KR", "Apple Color Emoji", Arial, sans-serif, "Segoe UI Emoji";
  --quiet: rgba(55, 53, 47, 0.65);
  --faint: rgba(55, 53, 47, 0.4);
  --rule: rgba(55, 53, 47, 0.16);
  --hover: rgba(55, 53, 47, 0.06);
  --shadow: 0 0 0 1px rgba(15, 15, 15, 0.05), 0 3px 6px rgba(15, 15, 15, 0.1), 0 9px 24px rgba(15, 15, 15, 0.2);
}
:root[data-scheme="dark"] {
  --quiet: rgba(255, 255, 255, 0.55);
  --faint: rgba(255, 255, 255, 0.3);
  --rule: rgba(255, 255, 255, 0.14);
  --hover: rgba(255, 255, 255, 0.06);
  --shadow: 0 0 0 1px rgba(255, 255, 255, 0.08), 0 3px 6px rgba(0, 0, 0, 0.3), 0 9px 24px rgba(0, 0, 0, 0.5);
}

/* The bar and the search below it */
:where(#bar, #find, .menu) button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
#bar, #find { flex: none; font: 12px/1.4 var(--sans); color: var(--foregroundMuted); background: var(--surface0);
  border-bottom: 1px solid var(--border); }
/* Pages stay light in a dark theme, but fields and their focus rings around them do not. */
:root[data-scheme="dark"] :is(#bar, #find) { color-scheme: dark; }
#bar { display: flex; align-items: center; gap: 4px; padding: 4px 8px; white-space: nowrap; }
#bar button, #find button { min-width: 26px; height: 24px; padding: 0 6px; border-radius: 5px; }
#bar button:hover, #find button:hover { background: var(--surface2); }
.icon { display: block; flex: none; width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
#bar .add-note .icon { display: none; }
#bar .space { flex: 1; }
#bar #changes, #bar #notes { flex: none; }
#bar #changes, #bar #notes { display: flex; }
#find { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 4px 8px; }
#find[hidden] { display: none; }
#find .group { display: flex; align-items: center; gap: 4px; flex: 0 1 auto; min-width: 0; }
#find input { width: 170px; min-width: 60px; flex: 0 1 170px; height: 24px; padding: 0 6px; box-sizing: border-box; font: inherit;
  color: var(--foreground); background: var(--surface1); border: 1px solid var(--border); border-radius: 5px; }
#find #matches { min-width: 32px; }
#find #close { margin-left: auto; }
@media (max-width: 640px), (pointer: coarse) {
  #percent { display: none; }
  #bar { gap: 0; }
  #bar .add-note .icon { display: block; }
  #bar .add-note span { display: none; }
}

/* Menus */
.popup { position: fixed; z-index: 20; font: 14px/1.2 var(--sans); color: var(--foreground); background: var(--surface0); border-radius: 8px; box-shadow: var(--shadow); }
.menu-box { outline: none; }
.menu { width: 264px; max-width: calc(100vw - 16px); max-height: min(380px, 60vh); overflow-y: auto; padding: 4px; box-sizing: border-box; }
.menu-group { padding: 10px 8px 6px; font-size: 12px; font-weight: 500; color: var(--quiet); }
.menu-group:empty, .menu-line { height: 1px; margin: 4px; padding: 0; background: var(--rule); }
.menu .menu-item { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 30px; padding: 4px 8px; border-radius: 5px; text-align: left; }
.menu .menu-item[aria-selected="true"] { background: var(--hover); }
.menu-item.danger[aria-selected="true"] { color: var(--statusDanger); }
.menu-icon { flex: none; display: grid; place-items: center; width: 20px; color: var(--quiet); }
.menu-icon .icon { width: 16px; height: 16px; }
.menu-item.danger[aria-selected="true"] .menu-icon { color: inherit; }
.menu-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.menu-hint, .menu-check { flex: none; font-size: 12px; color: var(--faint); }
.menu-check { color: var(--quiet); }
.menu-search { display: block; width: calc(100% - 16px); margin: 8px 8px 4px; height: 28px; padding: 0 8px; box-sizing: border-box; font: inherit; color: inherit;
  background: var(--hover); border: 0; border-radius: 5px; outline: none; }
/* Phones zoom in on smaller fields. */
@media (pointer: coarse) { .menu .menu-item { min-height: 42px; } #find input { font-size: 16px; } }

/* Changes and notes */
.changes { display: inline-flex; align-items: center; }
.changes[hidden] { display: none; }
.changes .dot { display: inline-block; width: 6px; height: 6px; margin-right: 5px; border-radius: 50%; vertical-align: 1px; background: currentColor; }
#bar .changes button { color: var(--added); }
.changes .place { font-variant-numeric: tabular-nums; }
:root { --added: #1f9d57; --moved: #4d74f0; --deleted: #e0483e; }
.rail { position: absolute; top: 0; bottom: 0; width: 8px; pointer-events: none; z-index: 2; }
.rail button { all: unset; box-sizing: border-box; position: absolute; right: 0; width: 8px; height: 3px;
  border-radius: 1px; background: var(--added); cursor: pointer; pointer-events: auto; }
.rail button::after { content: ""; position: absolute; inset: -2px 0; }
.rail button.moved { background: var(--moved); }
.rail button.deleted { background: var(--deleted); }
.rail button.current { width: 12px; height: 5px; outline: 1px solid var(--foreground); }
.old-mark { all: unset; position: absolute; width: 3px; border-radius: 2px; background: var(--deleted);
  cursor: pointer; pointer-events: auto; z-index: 1; }
.old-mark.moved { background: var(--moved); }
.old-mark::after { content: ""; position: absolute; inset: -2px -4px; }
.old-mark:hover, .old-mark:focus-visible { box-shadow: 0 0 0 2px rgba(224, 72, 62, 0.35); }
@media (pointer: coarse) { .old-mark::after { inset: -10px -12px; } }
@media (pointer: coarse) { #bar .changes button, #bar .add-note { min-width: 36px; height: 32px; } }
.change-popup { position: fixed; box-sizing: border-box; max-width: min(440px, calc(100vw - 16px)); max-height: 45vh;
  overflow: auto; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); z-index: 10;
  font: 13px/1.5 system-ui, sans-serif; color: var(--foreground); background: var(--surface0);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25); }
.change-popup .title { font-size: 11px; color: var(--foregroundMuted); }
.change-popup .old-text { white-space: pre-wrap; overflow-wrap: anywhere; user-select: text;
  text-decoration: line-through; text-decoration-color: var(--deleted); }
.change-popup button { all: unset; padding: 4px 0; color: var(--accent); cursor: pointer; }
.change-popup button:focus-visible { text-decoration: underline; }
.near-selection { position: fixed; z-index: 9; padding: 6px 12px; border: 0; border-radius: 14px; cursor: pointer;
  font: 12px system-ui, sans-serif; color: var(--accentForeground); background: var(--accent);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3); }
.near-selection[hidden] { display: none; }
.note-form { flex: none; box-sizing: border-box; padding: 10px 12px; border-top: 1px solid var(--border);
  font: 13px/1.5 system-ui, sans-serif; color: var(--foreground); background: var(--surface0); }
.note-place { font-size: 11px; color: var(--foregroundMuted); }
.note-form .quote { max-height: 3em; margin: 2px 0 6px; padding-left: 8px; overflow: hidden; white-space: pre-line;
  border-left: 3px solid var(--border); color: var(--foregroundMuted); }
.note-form .quote[hidden] { display: none; }
.note-form textarea { display: block; width: 100%; box-sizing: border-box; padding: 6px 8px; resize: vertical;
  border: 1px solid var(--border); border-radius: 6px; font: inherit; color: var(--foreground); background: var(--surface1); }
@media (pointer: coarse) { .note-form textarea { font-size: 16px; } .note-form button { min-height: 40px; } }
.note-form textarea:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
.note-buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
.note-buttons button { padding: 5px 14px; border: 0; border-radius: 6px; font: inherit; cursor: pointer;
  color: var(--foreground); background: var(--surface2); }
.note-buttons button.main { color: var(--accentForeground); background: var(--accent); }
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

export function button(className: string, label: string, face: string | Node, onClick: () => void): HTMLButtonElement {
  const node = element("button", className, face);
  node.type = "button";
  node.title = label;
  node.setAttribute("aria-label", label);
  node.onclick = onClick;
  return node;
}
