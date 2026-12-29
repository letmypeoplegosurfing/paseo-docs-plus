import type { Node } from "prosemirror-model";
import { type Command, type EditorState, Plugin, TextSelection, type Transaction } from "prosemirror-state";
import { CellSelection, TableMap } from "prosemirror-tables";
import type { EditorView } from "prosemirror-view";
import { childrenOf, isSimple, needsHtml, readCaption, writeCaption } from "../markdown/html";
import { schema } from "../markdown/schema";
import { ALONE } from "./blocks";
import { h, type MenuItem, openMenu } from "../../viewer/dom";
import { icon, type IconName } from "../../viewer/icons";
import type { Env } from "./env";
import {
  around,
  type Axis,
  countOf,
  type Grid,
  gridOf,
  groupAt,
  hasHeader,
  insertLine,
  keepHeaders,
  mergeIn,
  moveLine,
  type Rect,
  regular,
  removeLine,
  setHeader,
  splitAt,
  toTable,
} from "./grid";
import { editText } from "./node-views";

const { nodes } = schema;

/** A cell in its table. */
interface Place extends Rect {
  table: Node;
  /** The position before the table. */
  position: number;
  cell: Node;
}

export function cellPlace(state: EditorState, position = state.selection.from): Place | null {
  const $position = state.doc.resolve(position);
  for (let depth = $position.depth; depth > 0; depth -= 1) {
    const table = $position.node(depth);
    if (table.type !== nodes.table) continue;
    const start = $position.start(depth);
    // Between two cells, the one after the position counts.
    const at = $position.depth > depth + 1 ? $position.before(depth + 2) : $position.pos;
    const cell = state.doc.nodeAt(at);
    if (!cell?.type.spec.tableRole || $position.depth === depth) return null;
    return { table, position: start - 1, cell, ...TableMap.get(table).findCell(at - start) };
  }
  return null;
}

/** The cells that are selected, or the one with the cursor. */
function selectedPlace(state: EditorState): Place | null {
  const { selection } = state;
  const place = cellPlace(state);
  if (!place || !(selection instanceof CellSelection)) return place;
  const start = place.position + 1;
  const rect = TableMap.get(place.table).rectBetween(selection.$anchorCell.pos - start, selection.$headCell.pos - start);
  return { ...place, ...around(gridOf(place.table), rect) };
}

/** Replaces a table. Only rows that changed are touched. */
function replaceTable(tr: Transaction, position: number, table: Node, next: Node): Transaction {
  let first = 0;
  while (first < table.childCount && first < next.childCount && table.child(first) === next.child(first)) first += 1;
  let last = 0;
  while (
    last < table.childCount - first &&
    last < next.childCount - first &&
    table.child(table.childCount - 1 - last) === next.child(next.childCount - 1 - last)
  ) last += 1;
  const offset = (node: Node, count: number) => childrenOf(node).slice(0, count).reduce((sum, row) => sum + row.nodeSize, 0);
  if (first + last < Math.max(table.childCount, next.childCount)) {
    tr.replaceWith(
      position + 1 + offset(table, first),
      position + 1 + offset(table, table.childCount - last),
      childrenOf(next).slice(first, next.childCount - last),
    );
  }
  for (const name of ["form", "cols", "caption"]) {
    if (table.attrs[name] !== next.attrs[name]) tr.setNodeAttribute(position, name, next.attrs[name]);
  }
  return tr;
}

/** A table that needs no HTML is one of Markdown's own again. */
const withForm = (table: Node, form: string | null) =>
  table.type.create({ ...table.attrs, form: needsHtml(table) ? form : null }, table.content);

/** Changes a table and puts the cursor into a cell, or selects it. */
function change(place: Place, edit: (grid: Grid) => Grid, row: number, column: number, isSelected = false): Command {
  return (state, dispatch) => {
    const { table, position } = place;
    const before = gridOf(table);
    const next = edit(before);
    if (!next.cells.length) {
      dispatch?.(state.tr.delete(position, position + table.nodeSize).scrollIntoView());
      return true;
    }
    if (!dispatch) return true;
    const isOwn = table.attrs.form === "html";
    const tr = replaceTable(state.tr, position, table, toTable(table, isOwn ? keepHeaders(next, before) : regular(next)));
    dispatch(cursorInCell(tr, position, row, column, true, isSelected).setMeta(ALONE, true).scrollIntoView());
    return true;
  };
}

function cursorInCell(tr: Transaction, position: number, row: number, column: number, atEnd = true, isSelected = false): Transaction {
  const table = tr.doc.nodeAt(position);
  if (table?.type !== nodes.table) return tr;
  const { map, width, height } = TableMap.get(table);
  const clamp = (value: number, count: number) => Math.max(0, Math.min(value, count - 1));
  const at = position + 1 + map[clamp(row, height) * width + clamp(column, width)];
  if (isSelected) return tr.setSelection(CellSelection.create(tr.doc, at));
  const end = at + 1 + (tr.doc.nodeAt(at)?.content.size ?? 0);
  const [first, last] = [tr.doc.resolve(at + 1), tr.doc.resolve(end)];
  const selection = TextSelection.between(first, last);
  return tr.setSelection(atEnd ? TextSelection.near(last, -1) : selection);
}

export const addLine = (place: Place, axis: Axis, index: number) =>
  change(place, (grid) => insertLine(grid, axis, index), axis === "row" ? index : 0, axis === "row" ? 0 : index);
const copyLine = (place: Place, axis: Axis, index: number) =>
  change(place, (grid) => insertLine(grid, axis, index + 1, true), axis === "row" ? index + 1 : 0, axis === "row" ? 0 : index + 1);
export const deleteLine = (place: Place, axis: Axis, index: number) =>
  change(place, (grid) => removeLine(grid, axis, index), place.top, place.left);
/** Moves a row or a column to a gap between two others. */
export function shiftLine(place: Place, axis: Axis, index: number, gap: number): Command {
  const [start, end] = groupAt(gridOf(place.table), axis, index);
  const to = gap > index ? gap - (end - start) : gap;
  return change(place, (grid) => moveLine(grid, axis, index, gap), axis === "row" ? to : place.top, axis === "row" ? place.left : to);
}

const clearLine = (place: Place, axis: Axis, index: number) =>
  change(
    place,
    (grid) => ({
      ...grid,
      cells: grid.cells.map((cell) => {
        const [start, span] = axis === "row" ? [cell.top, cell.rowspan] : [cell.left, cell.colspan];
        const isIn = start <= index && start + span > index;
        return isIn ? { ...cell, node: cell.node.type.create(cell.node.attrs, nodes.paragraph.create()) } : cell;
      }),
    }),
    place.top,
    place.left,
  );

export const alignColumn = (place: Place, column: number, align: string | null) =>
  change(
    place,
    (grid) => ({
      ...grid,
      cells: grid.cells.map((cell) =>
        cell.left === column ? { ...cell, node: cell.node.type.create({ ...cell.node.attrs, align }, cell.node.content) } : cell,
      ),
    }),
    place.top,
    place.left,
  );

export const mergeCells = (place: Place) => change(place, (grid) => mergeIn(grid, place), place.top, place.left, true);
export const splitCell = (place: Place) => change(place, (grid) => splitAt(grid, place.top, place.left), place.top, place.left);

/** Switches the headers of the first row or column. Markdown's own tables always have a row of them. */
export const toggleHeader =
  (place: Place, axis: Axis): Command =>
  (state, dispatch) => {
    const { table, position } = place;
    const grid = gridOf(table);
    const next = withForm(toTable(table, setHeader(grid, axis, !hasHeader(grid, axis))), "html");
    dispatch?.(cursorInCell(replaceTable(state.tr, position, table, next), position, place.top, place.left).setMeta(ALONE, true));
    return true;
  };

function editCaption(view: EditorView, env: Env, { position, table }: Place): void {
  const element = view.nodeDOM(position);
  const anchor = element instanceof HTMLElement ? element.getBoundingClientRect() : new DOMRect(100, 100, 0, 0);
  editText(
    new DOMRect(anchor.left, anchor.top, anchor.width, 0),
    [{ name: "caption", label: env.t("caption"), value: readCaption(table.attrs.caption as string | null) }],
    ({ caption }) => {
      if (view.state.doc.nodeAt(position)?.type === nodes.table) {
        view.dispatch(view.state.tr.setNodeAttribute(position, "caption", writeCaption(caption)));
      }
    },
    { done: env.t("done") },
  );
}

/** What can be done with a table that is selected as a whole, or with the cells that are. */
export function tableItems(view: EditorView, env: Env, run: (command: Command) => void, cells = selectedPlace(view.state)): MenuItem[] {
  const { selection, doc } = view.state;
  const isWhole = !cells && doc.nodeAt(selection.from)?.type === nodes.table;
  // Two steps into the table is before its first cell.
  const place = cells ?? (isWhole ? cellPlace(view.state, selection.from + 2) : null);
  if (!place) return [];
  const { table, cell, top, bottom, left, right } = place;
  const grid = gridOf(table);
  const item = (id: string, icon: IconName, command: Command, isOn?: boolean): MenuItem => ({
    id,
    icon,
    label: env.t(id),
    group: env.t("table"),
    isOn,
    run: () => run(command),
  });
  const isSeveral = bottom - top > (cell.attrs.rowspan as number) || right - left > (cell.attrs.colspan as number);
  const merges = isWhole
    ? []
    : isSeveral
    ? [item("mergeCells", "merge", mergeCells(place))]
    : [
        ...(right < grid.width ? [item("mergeRight", "mergeRight", mergeCells({ ...place, right: right + 1 }))] : []),
        ...(bottom < grid.rows.length ? [item("mergeDown", "mergeDown", mergeCells({ ...place, bottom: bottom + 1 }))] : []),
        ...(cell.attrs.rowspan > 1 || cell.attrs.colspan > 1 ? [item("splitCell", "split", splitCell(place))] : []),
      ];
  return [
    ...merges,
    item("headerRow", "headerRow", toggleHeader(place, "row"), hasHeader(grid, "row")),
    item("headerColumn", "headerColumn", toggleHeader(place, "column"), hasHeader(grid, "column")),
    { id: "caption", icon: "caption", label: env.t("caption"), group: env.t("table"), run: () => editCaption(view, env, place) },
  ];
}

/** Tab goes to the next cell, and past the last one it adds a row. In a list, it indents first. */
export function nextCell(direction: -1 | 1, inList: Command): Command {
  return (state, dispatch, view) => {
    const place = cellPlace(state);
    if (!place) return false;
    if (state.selection.$from.node(-1).type === nodes.list_item && inList(state, dispatch, view)) return true;
    const { table, position, cell } = place;
    const cells = gridOf(table).cells;
    const index = cells.findIndex(({ node, top, left }) => node === cell && top === place.top && left === place.left) + direction;
    if (index < 0) return true;
    if (index >= cells.length) return addLine(place, "row", table.childCount)(state, dispatch);
    const { top, left } = cells[index];
    dispatch?.(cursorInCell(state.tr, position, top, left, false).scrollIntoView());
    return true;
  };
}

/** Enter goes to the cell below, and from the last row on to the text after the table. */
export const enterCell: Command = (state, dispatch) => {
  const place = cellPlace(state);
  if (!place) return false;
  const { table, position, cell, bottom, left } = place;
  const { $from, empty } = state.selection;
  const { tr } = state;
  if (!isSimple(cell) && !(state.selection instanceof CellSelection)) {
    // Enter goes on writing there. In an empty line at the end, it leaves the cell.
    const isLast = $from.node(-1) === cell && $from.index(-1) === cell.childCount - 1;
    if (!isLast || !empty || $from.parent.type !== nodes.paragraph || $from.parent.content.size) return false;
    tr.delete($from.before(), $from.after());
  }
  if (bottom < table.childCount) {
    dispatch?.(cursorInCell(tr, position, bottom, left).scrollIntoView());
    return true;
  }
  const after = position + (tr.doc.nodeAt(position)?.nodeSize ?? 0);
  if (!tr.doc.resolve(after).nodeAfter?.isTextblock) tr.insert(after, nodes.paragraph.create());
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
  return true;
};

const known = new WeakSet<Node>();

/** Keeps tables in Markdown's form, whatever was pasted or cut, unless somebody chose another one. */
export const regularTables = new Plugin({
  appendTransaction(transactions, _, state) {
    if (!transactions.some(({ docChanged }) => docChanged)) return null;
    const found: [number, Node][] = [];
    state.doc.descendants((node, position) => {
      if (node.type === nodes.table && node.attrs.form !== "html" && !known.has(node)) found.push([position, node]);
      return !node.isTextblock && node.type !== nodes.table;
    });
    const { tr } = state;
    for (const [position, table] of found.reverse()) {
      known.add(table);
      const next = toTable(table, regular(gridOf(table)));
      if (next !== table) replaceTable(tr, position, table, next);
    }
    return tr.docChanged ? tr : null;
  },
});

const DRAG_DISTANCE = 4;

/** Handles for the row and the column under the pointer, and buttons to add more at the edges. */
export class TableControls {
  private readonly row = h("button", { class: "table-handle row", tabindex: -1, hidden: true }, icon("dots"));
  private readonly column = h("button", { class: "table-handle column", tabindex: -1, hidden: true }, icon("more"));
  private readonly addRow = h("button", { class: "table-add row", tabindex: -1, hidden: true }, icon("plus"));
  private readonly addColumn = h("button", { class: "table-add column", tabindex: -1, hidden: true }, icon("plus"));
  private readonly line = h("div", { class: "table-line", hidden: true });
  private cell: HTMLElement | null = null;
  private isBusy = false;

  constructor(
    private readonly view: EditorView,
    private readonly env: Env,
    private readonly scroller: HTMLElement,
  ) {
    const all = [this.row, this.column, this.addRow, this.addColumn];
    const names = ["tableRow", "tableColumn", "addRow", "addColumn"];
    all.forEach((button, index) => {
      button.title = env.t(names[index]);
      button.setAttribute("aria-label", env.t(names[index]));
      button.addEventListener("mousedown", (event) => event.preventDefault());
    });
    scroller.append(...all, this.line);
    this.row.addEventListener("pointerdown", (event) => this.press(event, true));
    this.column.addEventListener("pointerdown", (event) => this.press(event, false));
    this.addRow.addEventListener("click", () => {
      const place = this.place();
      if (place) this.run(addLine(place, "row", place.table.childCount));
    });
    this.addColumn.addEventListener("click", () => {
      const place = this.place();
      if (place) this.run(addLine(place, "column", TableMap.get(place.table).width));
    });
    scroller.addEventListener("pointermove", (event) => {
      if (!this.isBusy && !event.buttons) this.follow(event.target as HTMLElement, event.clientX, event.clientY);
    });
    // On touch screens, the cell with the cursor has the handles.
    scroller.addEventListener("click", (event) => this.follow(event.target as HTMLElement, event.clientX, event.clientY));
  }

  private run(command: Command): void {
    command(this.view.state, this.view.dispatch, this.view);
    this.view.focus();
    this.hide();
  }

  private place(): Place | null {
    if (!this.cell?.isConnected) return null;
    return cellPlace(this.view.state, this.view.posAtDOM(this.cell, 0) - 1);
  }

  hide(): void {
    if (this.isBusy) return;
    this.cell = null;
    for (const element of [this.row, this.column, this.addRow, this.addColumn]) element.hidden = true;
  }

  private follow(target: HTMLElement, x: number, y: number): void {
    if (target.closest?.(".table-handle, .table-add")) return;
    const cell = target.closest?.<HTMLElement>("td, th");
    const isOwn = cell && this.view.dom.contains(cell) && !cell.closest("[contenteditable=false]");
    if (!isOwn || !this.view.editable) {
      const table = this.cell?.closest("table")?.getBoundingClientRect();
      const near = 24;
      const isNear = table && x > table.left - near && x < table.right + near && y > table.top - near && y < table.bottom + near;
      if (!isNear) this.hide();
      return;
    }
    this.cell = cell;
    const table = cell.closest("table") as HTMLElement;
    const box = this.scroller.getBoundingClientRect();
    const inside = cell.getBoundingClientRect();
    // Without the caption.
    const outside = (table.querySelector("tbody") ?? table).getBoundingClientRect();
    const move = (element: HTMLElement, left: number, top: number, width: number, height: number) => {
      element.hidden = false;
      element.style.left = `${left - box.left}px`;
      element.style.top = `${top - box.top + this.scroller.scrollTop}px`;
      element.style.width = `${width}px`;
      element.style.height = `${height}px`;
    };
    const left = Math.max(outside.left, box.left);
    move(this.row, left - 7, inside.top + inside.height / 2 - 12, 14, 24);
    move(this.column, inside.left + inside.width / 2 - 12, outside.top - 7, 24, 14);
    const frame = table.parentElement?.getBoundingClientRect() ?? outside;
    move(this.addRow, outside.left, outside.bottom + 2, Math.min(outside.right, frame.right) - outside.left, 16);
    move(this.addColumn, Math.min(outside.right, frame.right) + 2, outside.top, 16, outside.height);
  }

  private press(start: PointerEvent, isRow: boolean): void {
    const place = this.place();
    const table = this.cell?.closest("table");
    if (!place || !table || start.button !== 0) return;
    start.preventDefault();
    const handle = isRow ? this.row : this.column;
    const lines = linesOf(this.view, place, isRow);
    const from = isRow ? place.top : place.left;
    let gap: number | null = null;
    this.isBusy = true;
    const move = (event: PointerEvent) => {
      if (gap === null && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < DRAG_DISTANCE) return;
      const at = isRow ? event.clientY : event.clientX;
      gap = lines.findIndex((line, index) => index === lines.length - 1 || at < (line + lines[index + 1]) / 2);
      const box = this.scroller.getBoundingClientRect();
      const outside = table.getBoundingClientRect();
      this.line.hidden = false;
      const [left, top] = isRow ? [outside.left, lines[gap] - 1] : [lines[gap] - 1, outside.top];
      this.line.style.left = `${left - box.left}px`;
      this.line.style.top = `${top - box.top + this.scroller.scrollTop}px`;
      this.line.style.width = `${isRow ? outside.width : 2}px`;
      this.line.style.height = `${isRow ? 2 : outside.height}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      this.line.hidden = true;
      this.isBusy = false;
      if (gap === null) openMenu(this.items(place, isRow), handle.getBoundingClientRect());
      else if (gap !== from && gap !== from + 1) this.run(shiftLine(place, isRow ? "row" : "column", from, gap));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  private items(place: Place, isRow: boolean): MenuItem[] {
    const { env, view } = this;
    const run = (command: Command) => this.run(command);
    const item = (id: string, icon: IconName, command: Command, more: Partial<MenuItem> = {}): MenuItem => ({
      id,
      icon,
      label: env.t(id),
      run: () => run(command),
      ...more,
    });
    const axis = isRow ? "row" : "column";
    const index = isRow ? place.top : place.left;
    const grid = gridOf(place.table);
    const [start, end] = groupAt(grid, axis, index);
    const before = start > 0 && item(isRow ? "moveUp" : "moveLeft", isRow ? "up" : "left", shiftLine(place, axis, index, start - 1));
    const after = end < countOf(grid, axis) && item(isRow ? "moveDown" : "moveRight", isRow ? "down" : "right", shiftLine(place, axis, index, end + 1));
    const align = place.cell.attrs.align as string | null;
    const side = (id: string, icon: IconName, name: string) =>
      item(id, icon, alignColumn(place, index, align === name ? null : name), { group: env.t("alignment"), isOn: align === name });
    return [
      item(isRow ? "insertAbove" : "insertLeft", isRow ? "insertAbove" : "insertLeft", addLine(place, axis, index)),
      item(isRow ? "insertBelow" : "insertRight", isRow ? "insertBelow" : "insertRight", addLine(place, axis, isRow ? place.bottom : place.right)),
      item("duplicate", "duplicate", copyLine(place, axis, index)),
      ...(before ? [before] : []),
      ...(after ? [after] : []),
      ...(isRow ? [] : [side("alignLeft", "alignLeft", "left"), side("alignCenter", "alignCenter", "center"), side("alignRight", "alignRight", "right")]),
      ...tableItems(view, env, run, place),
      item("clear", "erase", clearLine(place, axis, index), { group: " " }),
      item("delete", "trash", deleteLine(place, axis, index), { group: " ", isDanger: true }),
    ];
  }
}

/** Where rows or columns start on the screen, and where the last one ends. */
function linesOf(view: EditorView, { table, position }: Place, isRow: boolean): number[] {
  const { map, width } = TableMap.get(table);
  const lines: number[] = [];
  for (const { top, left, rowspan, colspan } of gridOf(table).cells) {
    const element = view.nodeDOM(position + 1 + map[top * width + left]);
    if (!(element instanceof HTMLElement)) continue;
    const rect = element.getBoundingClientRect();
    const [start, end] = isRow ? [top, top + rowspan] : [left, left + colspan];
    lines[start] = isRow ? rect.top : rect.left;
    lines[end] ??= isRow ? rect.bottom : rect.right;
  }
  // A row or column of which nothing is left but the merged cells around it.
  for (let line = 0; line < lines.length; line += 1) lines[line] ??= lines[line - 1];
  return lines;
}
