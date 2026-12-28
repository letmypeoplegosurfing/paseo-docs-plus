/**
 * What all documents have in common: finding out what changed, going through the changes and
 * collecting notes. The pages that show them get this as the global `viewer`, see
 * scripts/pack-viewer.mjs.
 */
export { createBar } from "./bar";
export { createChangeList } from "./change-list";
export { FORMULA, shownText } from "./compare-sheets";
export { createComparer, serve } from "./comparer";
export { cellsAddress, columnName, createNotes, cutQuote } from "./notes";
export { h } from "./dom";
export { finishSyllables, forwardKeys } from "./keys";
export { createPopup } from "./popup";
export { button, element } from "./style";
