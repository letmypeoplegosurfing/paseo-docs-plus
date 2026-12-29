/**
 * Letter sizes follow Notion's, measured in its HTML export; the distances around headings are wider. `rem` is 16 px
 * times the zoom. Colors of surfaces come from the app's theme, see `showTheme`.
 */
export const page = `
:root {
  --zoom: 1;
  --text-size: 1rem;
  --line-height: 1.6;
  --text-weight: 300;
  --change-current: rgba(20, 30, 40, 0.16);
  --heading-line: 1.3;
  --heading-weight: 600;
  --h1: 1.875em; --h1-above: 1.5em;
  --h2: 1.5em; --h2-above: 1.6em;
  --h3: 1.25em; --h3-above: 1.5em;
  --h4: 1.125em; --h5: 1em; --h6: 0.875em; --h4-above: 1.4em; --heading-below: 0.75rem;
  --block-y: 0.25rem; --block-x: 0.125rem; --between: 0.125rem;
  --page-width: 44.25rem;
  --bullet-indent: 1.7em; --number-indent: 1.6em;
  --mono: SFMono-Regular, Menlo, Consolas, "Liberation Mono", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans Mono CJK KR", monospace;
  --ink: rgb(55, 53, 47);
  --code-ink: #eb5757;
  --code-back: rgba(135, 131, 120, 0.15);
  --panel: rgb(247, 246, 243);
  --select: rgba(35, 131, 226, 0.16);
  --hl-word: #8250a8; --hl-text: #2f7d4f; --hl-number: #a8571b; --hl-name: #2a6cb0; --hl-note: #7d7a73;
  color-scheme: light;
}
:root[data-scheme="dark"] {
  --change-current: rgba(255, 255, 255, 0.24);
  --ink: rgba(255, 255, 255, 0.81);
  --code-back: rgba(135, 131, 120, 0.25);
  --panel: rgba(255, 255, 255, 0.05);
  --select: rgba(35, 131, 226, 0.3);
  --hl-word: #c79bee; --hl-text: #8ccf9f; --hl-number: #e8a870; --hl-name: #82b7f0; --hl-note: #918e87;
  color-scheme: dark;
}
html { font-size: calc(16px * var(--zoom)); height: 100%; -webkit-text-size-adjust: 100%; }
body { margin: 0; height: 100%; display: flex; flex-direction: column; overflow: hidden;
  background: var(--surface0); color: var(--ink); font-family: var(--sans); }
[hidden] { display: none !important; }
button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }

/* Around the text. These parts keep their size at every zoom. The bar is in viewer/style.ts. */
#banner { font: 12px/1.4 var(--sans); color: var(--foregroundMuted); background: var(--surface0); }
#bar #words { overflow: hidden; text-overflow: ellipsis; }
#bar #status[data-state="failed"], #bar #status[data-state="conflict"], #bar #status[data-state="deleted"],
#bar #status[data-state="unencodable"] { color: var(--statusDanger); }
#bar #status { flex: none; }
#bar #status:empty { display: none; }
#bar #source[aria-pressed="true"] { color: var(--accentForeground); background: var(--accent); }
#banner { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 12px; max-height: 45%; overflow: auto;
  color: var(--foreground); background: var(--surface2); border-bottom: 1px solid var(--border); }
#banner .text { flex: 1 1 240px; }
#banner button { height: 26px; padding: 0 10px; border-radius: 5px; background: var(--surface0); border: 1px solid var(--border); }
#banner details { flex-basis: 100%; }
#banner table { width: 100%; table-layout: fixed; border-collapse: collapse; margin-top: 6px; background: var(--surface0); }
#banner th, #banner td { border: 1px solid var(--border); padding: 4px 6px; text-align: left; vertical-align: top;
  white-space: pre-wrap; overflow-wrap: anywhere; }
#notice { position: fixed; left: 50%; bottom: 60px; transform: translateX(-50%); max-width: 80%; z-index: 40;
  padding: 8px 14px; border-radius: 6px; font: 13px/1.4 var(--sans); color: var(--surface0); background: var(--foreground); }
#main { flex: 1; min-height: 0; position: relative; }
.scroll { height: 100%; overflow: auto; position: relative; scrollbar-color: var(--faint) transparent; }
#outline { position: absolute; z-index: 5; right: 8px; top: 50%; transform: translateY(-50%); max-height: 70%; overflow: hidden;
  display: flex; flex-direction: column; padding: 6px; border-radius: 10px; font: 13px/1.3 var(--sans); }
#outline button { display: flex; align-items: center; justify-content: flex-end; min-height: 12px; padding: 0 4px; }
#outline .line { width: 16px; height: 2px; border-radius: 2px; background: var(--faint); }
#outline [data-depth="1"] .line { width: 12px; }
#outline [data-depth="2"] .line, #outline [data-depth="3"] .line { width: 8px; }
#outline [aria-current] .line { background: var(--ink); }
#outline .name { display: none; }
#outline:hover { width: 220px; overflow: auto; background: var(--surface0); box-shadow: var(--shadow); }
#outline:hover .line { display: none; }
#outline:hover .name { display: block; flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 5px 4px; }
#outline:hover button { border-radius: 5px; flex: none; color: var(--quiet); }
#outline:hover button:hover { background: var(--hover); }
#outline:hover [aria-current] { color: var(--accent); }
#outline:hover [data-depth="1"] { padding-left: 16px; }
#outline:hover [data-depth="2"] { padding-left: 28px; }
#outline:hover [data-depth="3"] { padding-left: 40px; }
@media (max-width: 640px), (pointer: coarse) {
  #outline, #zoomIn, #zoomOut { display: none; }
  /* The number of words gives way to the changes. */
  #bar:has(.changes:not([hidden])) #words { display: none; }
}

/* The page */
.page { min-height: 100%; display: flex; flex-direction: column; }
.document { outline: none; font: var(--text-weight) var(--text-size)/var(--line-height) var(--sans); white-space: pre-wrap; word-break: break-word;
  overflow-wrap: anywhere; font-variant-ligatures: none; font-feature-settings: "liga" 0; caret-color: var(--ink);
  -webkit-font-smoothing: auto; }
.page > .document { flex: 1 0 auto; box-sizing: border-box; width: 100%; max-width: calc(var(--page-width) + 2 * var(--side)); margin: 0 auto;
  padding: 1.5rem var(--side) 30vh; --side: clamp(52px, 8vw, 96px); }
.full-width .page > .document { max-width: none; }
.small-text .document { --text-size: 0.875rem; }
@media (pointer: coarse) { .page > .document { --side: min(16px, 8vw); } }
.document > :first-child { margin-top: 0; }
.document p { margin: var(--between) 0; padding: var(--block-y) var(--block-x); }
.document h1, .document h2, .document h3, .document h4, .document h5, .document h6 {
  font-weight: var(--heading-weight); line-height: var(--heading-line); margin: var(--h4-above) 0 var(--heading-below); padding: var(--block-y) var(--block-x); }
.document h1 { font-size: var(--h1); margin-top: var(--h1-above); }
.document h2 { font-size: var(--h2); margin-top: var(--h2-above); }
.document h3 { font-size: var(--h3); margin-top: var(--h3-above); }
.document h4 { font-size: var(--h4); }
.document h5 { font-size: var(--h5); }
.document h6 { font-size: var(--h6); color: var(--quiet); }
/* A heading right below another one belongs to it, and one that starts a box needs no distance. */
.document :is(h1, h2, h3, h4, h5, h6) + :is(h1, h2, h3, h4, h5, h6) { margin-top: 0.7em; }
.document :is(blockquote, li, .task-text, .callout-body) > :is(h1, h2, h3, h4, h5, h6):first-child { margin-top: var(--between); }
.document strong, .document b { font-weight: 600; }
.document a { color: inherit; text-decoration: underline; text-decoration-color: var(--faint); text-decoration-thickness: 0.05em; text-underline-offset: 0.2em;
  opacity: 0.7; cursor: pointer; }
.document a[href]:has(img) { opacity: 1; }
.document :not(pre) > code { font-family: var(--mono); font-size: 85%; padding: 0.2em 0.4em; border-radius: 4px; color: var(--code-ink); background: var(--code-back); }
.document mark { color: inherit; background: rgba(255, 212, 0, 0.35); }
.document kbd { font: 85% var(--mono); padding: 0.15em 0.4em; border-radius: 4px; border: 1px solid var(--rule); box-shadow: inset 0 -1px var(--rule); }
.document sub, .document sup { line-height: 0; font-size: 75%; }
.document ul, .document ol { margin: 0; padding: 0; padding-left: var(--bullet-indent); }
.document ol { padding-left: var(--number-indent); }
.document ul { list-style-type: disc; }
.document ul ul { list-style-type: circle; }
.document ul ul ul { list-style-type: square; }
.document ul ul ul ul { list-style-type: disc; }
.document ol ol { list-style-type: lower-alpha; }
.document ol ol ol { list-style-type: lower-roman; }
.document ol ol ol ol { list-style-type: decimal; }
/* The items of a list belong together. */
.document li { --block-y: 0.1875rem; --between: 0.0625rem; margin: 0; padding: 0; }
.document li.task { display: flex; margin-left: calc(-1 * var(--bullet-indent)); }
.document ol > li.task { margin-left: calc(-1 * var(--number-indent)); }
.task-box { flex: none; width: var(--bullet-indent); padding-top: calc(var(--block-y) + var(--between)); height: calc(1em * var(--line-height)); display: flex; align-items: center;
  box-sizing: content-box; user-select: none; }
.task-box input { width: 1em; height: 1em; margin: 0 0 0 0.125em; accent-color: var(--accent); cursor: pointer; }
.task-text { flex: 1; min-width: 0; }
.task.checked > .task-text > p:first-child { text-decoration: line-through; opacity: 0.375; }
.toggle { display: flex; }
.toggle-button { flex: none; width: 1.5em; height: calc(1em * var(--line-height)); margin-top: calc(var(--block-y) + var(--between)); border-radius: 4px; user-select: none; }
.toggle-button:hover { background: var(--hover); }
.toggle-button::before { content: ""; display: block; width: 0; height: 0; margin: auto; border: 0.3em solid transparent; border-left: 0.5em solid currentColor;
  border-right: 0; transition: transform 0.15s; }
.toggle.open > .toggle-button::before { transform: rotate(90deg); }
.toggle-content { flex: 1; min-width: 0; padding-left: 0.125rem; }
.toggle:not(.open) > .toggle-content > :not(summary) { display: none; }
.document summary { display: block; margin: var(--between) 0; padding: var(--block-y) var(--block-x); }
.document blockquote { margin: 0.5rem 0; padding: 0 0.9em; border-left: 3px solid currentColor; }
.callout { display: flex; margin: 0.5rem 0; padding: 0.75rem 1rem 0.75rem 0.75rem; border-radius: 4px; background: var(--callout, var(--panel)); }
.callout[data-kind="NOTE"] { --callout: rgba(35, 131, 226, 0.1); --callout-ink: #2b7bd0; }
.callout[data-kind="TIP"] { --callout: rgba(68, 131, 97, 0.13); --callout-ink: #3d7d5b; }
.callout[data-kind="IMPORTANT"] { --callout: rgba(144, 101, 176, 0.13); --callout-ink: #8557a8; }
.callout[data-kind="WARNING"] { --callout: rgba(203, 145, 47, 0.15); --callout-ink: #a86f14; }
.callout[data-kind="CAUTION"] { --callout: rgba(212, 76, 71, 0.12); --callout-ink: #c74440; }
:root[data-scheme="dark"] .callout[data-kind="NOTE"] { --callout-ink: #6fb0f2; }
:root[data-scheme="dark"] .callout[data-kind="TIP"] { --callout-ink: #7cc49c; }
:root[data-scheme="dark"] .callout[data-kind="IMPORTANT"] { --callout-ink: #c39be0; }
:root[data-scheme="dark"] .callout[data-kind="WARNING"] { --callout-ink: #e3b25a; }
:root[data-scheme="dark"] .callout[data-kind="CAUTION"] { --callout-ink: #f08a85; }
.callout-icon { flex: none; align-self: flex-start; display: grid; place-items: center; width: 1.5rem; height: calc(1rem * var(--line-height)); margin-top: calc(var(--block-y) + var(--between)); border-radius: 4px; color: var(--callout-ink, var(--quiet)); user-select: none; }
.callout-icon .icon { width: 1.25rem; height: 1.25rem; }
.callout-icon:hover { background: var(--hover); }
.callout-body { flex: 1; min-width: 0; margin-left: 0.5rem; }
.document hr { border: 0; height: 1px; background: var(--rule); margin: 0.375rem 0; padding: 0.4rem 0; background-clip: content-box; }
.code-block { position: relative; margin: 0.5rem 0; border-radius: 4px; background: var(--panel); }
.document pre { margin: 0; padding: 1em; font: 85%/var(--line-height) var(--mono); tab-size: 2; white-space: pre-wrap; overflow-wrap: anywhere; word-break: normal; }
.code-block > pre { padding: 2.2em 1.2em 1.4em; }
.code-block code { display: block; outline: none; }
.code-bar { position: absolute; inset: 4px 6px auto 8px; display: flex; justify-content: space-between; font: 12px/1 var(--sans); color: var(--quiet); user-select: none; opacity: 0; transition: opacity 0.1s; }
.code-block:hover > .code-bar, .code-block.is-open > .code-bar { opacity: 1; }
.code-bar button { padding: 5px 7px; border-radius: 4px; }
.code-bar button:hover { background: var(--hover); }
.diagram { padding: 0.5em 1em 1em; text-align: center; cursor: default; }
.diagram:empty { display: none; }
.diagram { overflow-x: auto; }
.diagram-room { position: absolute; top: 0; left: 0; visibility: hidden; pointer-events: none; }
.diagram, .diagram-room, .enlarged { font: 16px/1.5 var(--sans); letter-spacing: normal; }
.diagram svg { display: block; margin: 0 auto; height: auto; }
.in-page-colors .cluster > rect { rx: 12px; ry: 12px; }
.in-page-colors .node > rect:not([rx]), .in-page-colors .actor, .in-page-colors .note { rx: 8px; ry: 8px; }
.in-page-colors .edgeLabel > rect { stroke: none; }
/* Mermaid multiplies the bands of a Sankey diagram with the page, which hides them on a dark one. */
:root[data-scheme="dark"] .in-page-colors .link { mix-blend-mode: normal !important; }
.diagram .problem { padding: 0; background: none; text-align: left; }
.code-block:not(.has-diagram) .enlarge, .code-block.failed .enlarge { display: none; }
.enlarged { position: fixed; inset: 0; z-index: 60; background: var(--surface0); }
.enlarged > div { width: 100%; height: 100%; overflow: auto; display: flex; padding: 48px 24px 24px; }
.enlarged > div > svg { flex: none; margin: auto; }
.enlarged > button { display: grid; place-items: center; position: absolute; right: 12px; top: 10px; width: 32px; height: 32px; border-radius: 4px; color: var(--quiet); background: var(--panel); }
.has-diagram { background: none; box-shadow: inset 0 0 0 1px var(--rule); }
.has-diagram:not(.failed):not(.is-open) > pre { display: none; }
.has-diagram:not(.is-open) > .diagram { padding-top: 2em; }
.muted { color: var(--faint); }
.problem { color: var(--statusDanger); }
.math-block { margin: 0.25rem 0; padding: 0.5rem; text-align: center; border-radius: 4px; cursor: pointer; overflow-x: auto; }
.math-inline { cursor: pointer; border-radius: 4px; padding: 0 0.1em; }
.math-block:hover, .math-inline:hover { background: var(--hover); }
.source-block { position: relative; margin: 0.25rem 0; padding: 0 var(--block-x); white-space: normal; }
.source-block > div > pre { padding: 0.5em 0.75em; border-radius: 4px; background: var(--panel); color: var(--quiet); cursor: pointer; }
.source-button { position: absolute; right: 6px; top: 6px; padding: 5px 8px; border-radius: 4px; font: 12px/1 var(--sans); color: #fff; background: rgba(15, 15, 15, 0.6); opacity: 0; user-select: none; white-space: nowrap; }
/* A button over an icon would hide it. */
.image.is-small > .source-button { right: auto; left: 0; top: calc(100% + 2px); z-index: 2; background: #0f0f0f; pointer-events: none; }
.image.is-small:hover > .source-button { pointer-events: auto; }
.source-block:hover > .source-button, .image:hover > .source-button, .source-button:focus { opacity: 1; }
.html-inline { display: inline-block; width: 0; }
.image { position: relative; display: inline-block; max-width: 100%; vertical-align: bottom; }
.document img { max-width: 100%; border-radius: 1px; }
.document img:is([width], :not([height])) { height: auto; }
.document .image:has(> img[align="left"]) { float: left; margin: 0.25em 1em 0.25em 0; }
.document .image:has(> img[align="right"]) { float: right; margin: 0.25em 0 0.25em 1em; }
.image img[data-state="loading"] { min-width: 4em; min-height: 3em; background: var(--panel); }
.image-placeholder { display: inline-flex; flex-direction: column; align-items: flex-start; gap: 2px; max-width: 100%; box-sizing: border-box; padding: 10px 14px; border-radius: 4px;
  font: 13px/1.4 var(--sans); color: var(--quiet); background: var(--panel); text-align: left; }
.image-placeholder small { max-width: 100%; overflow: hidden; text-overflow: ellipsis; color: var(--faint); }
.document table { display: block; width: max-content; max-width: 100%; overflow-x: auto; margin: 0.5rem 0; border-collapse: collapse; font-size: 0.875em; white-space: pre-wrap; }
.document th, .document td { border: 1px solid var(--rule); padding: 0.5rem; min-width: 5rem; max-width: 26rem; text-align: left; vertical-align: top; line-height: var(--line-height); }
.document th { font-weight: 500; background: var(--panel); }
.document :is(th, td)[valign="middle"] { vertical-align: middle; }
.document :is(th, td)[valign="bottom"] { vertical-align: bottom; }
.document :is(th, td)[nowrap] { white-space: nowrap; }
.document :is(th, td) > p { margin: 0; padding: 0; }
.document :is(th, td) > p + p { margin-top: 0.5em; }
.document :is(th, td) > :first-child { margin-top: 0; }
.document :is(th, td)[colspan]:not([colspan="1"]) { max-width: none; }
.document table[align="center"] { margin-inline: auto; }
.document table[align="right"] { margin-left: auto; }
.document caption { padding: 0.25rem 0.5rem; color: var(--quiet); }
.document .selectedCell { background: var(--select); }
.footnote { display: flex; gap: 0.4em; font-size: 0.875em; color: var(--quiet); }
.footnote-label { padding: var(--between) 0; padding-top: calc(var(--block-y) + var(--between)); user-select: none; }
.footnote-text { flex: 1; min-width: 0; }
.footnote-reference { cursor: pointer; color: var(--accent); padding: 0 0.15em; }

/* What the editor adds to the page */
.empty::before { content: attr(data-placeholder); float: left; height: 0; color: var(--faint); font-weight: inherit; pointer-events: none; }
.document ::selection { background: var(--select); }
.selecting { caret-color: transparent; }
.selecting ::selection { background: transparent !important; }
.selected-block { position: relative; }
.selected-block::after { content: ""; position: absolute; inset: 0; border-radius: 4px; background: var(--select); pointer-events: none; }
.selected, .ProseMirror-selectednode { border-radius: 3px; box-shadow: 0 0 0 2px var(--select); background: var(--select); }
.change-added, .caption-change-added > caption { background-color: rgba(46, 204, 113, 0.3); }
.change-moved, .caption-change-moved > caption { background-color: rgba(77, 116, 240, 0.25); }
/* A picture covers its background. */
.image.change-added { outline: 3px solid rgba(46, 204, 113, 0.7); }
.image.change-moved { outline: 3px solid rgba(77, 116, 240, 0.6); }
.no-marks .image { outline: none; }
.change-current { background-image: linear-gradient(var(--change-current), var(--change-current)); }
.no-marks :is(.change-added, .change-moved, .change-current), .no-marks table > caption { background-color: transparent; background-image: none; }
.no-marks .old-marks { display: none; }
.noted { background-color: rgba(255, 200, 0, 0.4); }
.old-marks { position: absolute; left: 0; top: 0; width: 0; height: 0; }
/* The code stays in the text and takes up no space. */
.emoji-code { font-size: 0; letter-spacing: 0; }
.match { background: rgba(255, 200, 0, 0.4); }
.match.current { background: rgba(255, 120, 0, 0.6); }
.hljs-keyword, .hljs-literal, .hljs-tag, .hljs-doctag, .hljs-type { color: var(--hl-word); }
.hljs-string, .hljs-regexp, .hljs-addition, .hljs-quote { color: var(--hl-text); }
.hljs-number, .hljs-symbol, .hljs-attr, .hljs-variable, .hljs-template-variable { color: var(--hl-number); }
.hljs-title, .hljs-name, .hljs-section, .hljs-built_in, .hljs-selector-class, .hljs-selector-id, .hljs-property { color: var(--hl-name); }
.hljs-comment, .hljs-meta, .hljs-deletion { color: var(--hl-note); }
.hljs-emphasis { font-style: italic; }
.hljs-strong { font-weight: 600; }
.handles { position: absolute; z-index: 4; display: flex; height: 24px; user-select: none; }
.handles button { display: grid; place-items: center; width: 20px; height: 24px; border-radius: 4px; color: var(--faint); }
.handles .icon { width: 16px; height: 16px; }
.handles .handle-grip { cursor: grab; touch-action: none; }
.handles button:hover { background: var(--hover); color: var(--quiet); }
.pressed .document { user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.drop-line { position: absolute; z-index: 6; height: 3px; border-radius: 2px; background: rgba(35, 131, 226, 0.55); pointer-events: none; }
.drag-ghost { position: fixed; left: 0; top: 0; z-index: 30; width: 420px; max-height: 160px; overflow: hidden; opacity: 0.5; pointer-events: none; }
.table-handle, .table-add, .table-line { position: absolute; z-index: 4; box-sizing: border-box; }
.table-handle { border-radius: 4px; background: var(--surface0); box-shadow: 0 0 0 1px var(--rule); color: var(--quiet); cursor: grab; touch-action: none;
  display: flex; align-items: center; justify-content: center; }
.table-handle .icon { width: 12px; height: 12px; }
.table-handle:hover { background: var(--surface2); }
.table-add { border-radius: 4px; background: var(--hover); color: var(--quiet); font: 13px/1 var(--sans); opacity: 0.6; }
.table-add .icon { width: 12px; height: 12px; margin: auto; }
.table-add:hover { opacity: 1; }
.table-line { background: rgb(35, 131, 226); pointer-events: none; }
.ProseMirror-gapcursor { display: none; pointer-events: none; position: absolute; }
.ProseMirror-gapcursor::after { content: ""; display: block; position: absolute; top: -2px; width: 20px; border-top: 1px solid var(--ink); }
.ProseMirror-focused .ProseMirror-gapcursor { display: block; }
.ProseMirror-separator { display: inline !important; border: none !important; margin: 0 !important; width: 0 !important; height: 0 !important; }

/* Small windows. Menus are in viewer/style.ts. */
.toolbar { display: flex; align-items: center; padding: 3px; }
.toolbar button { display: flex; align-items: center; justify-content: center; min-width: 28px; height: 28px; padding: 0 6px; border-radius: 5px; }
.toolbar button[hidden] { display: none; }
.toolbar .icon { width: 16px; height: 16px; }
.toolbar button:hover { background: var(--hover); }
.toolbar .toolbar-text { font-size: 13px; }
.toolbar [aria-pressed="true"], .touch-bar [aria-pressed="true"] { color: var(--accent); }
.toolbar .toolbar-kind { gap: 2px; font-size: 13px; margin-right: 2px; border-right: 1px solid var(--rule); border-radius: 5px 0 0 5px; }
.link-card { display: flex; align-items: center; gap: 2px; padding: 4px 4px 4px 10px; font-size: 13px; }
.link-address { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--quiet); margin-right: 4px; }
.link-card button { padding: 6px 8px; border-radius: 5px; }
.link-card button:hover { background: var(--hover); }
.edit-box { display: flex; flex-direction: column; gap: 8px; width: 340px; max-width: calc(100vw - 16px); box-sizing: border-box; padding: 10px; }
.edit-box label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--quiet); }
.edit-box input, .edit-box textarea { padding: 6px 8px; border: 1px solid var(--rule); border-radius: 5px; font: 14px/1.4 var(--sans); color: var(--foreground); background: var(--surface1); resize: vertical; }
.edit-box textarea { font: 13px/1.5 var(--mono); }
.edit-box .primary { align-self: flex-end; padding: 7px 14px; border-radius: 5px; color: var(--accentForeground); background: var(--accent); }
.touch-bar { flex: none; display: flex; overflow-x: auto; border-top: 1px solid var(--border); background: var(--surface0); user-select: none; -webkit-user-select: none; }
.touch-bar .icon { width: 19px; height: 19px; margin: auto; }
.touch-bar button { flex: none; min-width: 44px; height: 44px; font: 17px/1 var(--sans); color: var(--quiet); }
@media (pointer: coarse) {
  .code-bar, .source-button { opacity: 1; }
  .edit-box input, .edit-box textarea { font-size: 16px; }
}

/* Text as it is in the file */
.page > .cm-editor { flex: 1 0 auto; box-sizing: border-box; width: 100%; margin: 0 auto; --side: clamp(20px, 8vw, 96px); max-width: calc(var(--page-width) + 2 * var(--side)); color: var(--ink); font-size: var(--text-size); }
.small-text .cm-editor { --text-size: 0.875rem; }
.full-width .page > .cm-editor { max-width: none; }
.cm-editor.cm-focused { outline: none !important; }
.cm-editor .cm-scroller { font-family: var(--mono); font-weight: var(--text-weight); line-height: var(--line-height); overflow: visible; }
.cm-editor .cm-content { padding: 1.5rem var(--side) 30vh; caret-color: var(--ink); }
.cm-editor .cm-line { padding: 0 var(--block-x); }
.cm-editor .cm-cursor { border-left-color: var(--ink) !important; }
.cm-editor .cm-selectionBackground { background: var(--select) !important; }
.cm-editor .cm-searchMatch { background: rgba(255, 200, 0, 0.4); }
.cm-editor .cm-searchMatch-selected { background: rgba(255, 120, 0, 0.6); }
.source-heading { font-weight: 600; color: var(--hl-name); }
.source-strong { font-weight: 600; }
.source-em { font-style: italic; }
.source-strike { text-decoration: line-through; }
.source-link { color: var(--hl-name); }
.source-code { color: var(--hl-number); }
.source-mark { color: var(--faint); }
@media (pointer: coarse) { .page > .cm-editor { --side: min(16px, 8vw); } }
`;
