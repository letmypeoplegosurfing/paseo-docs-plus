import { Fragment, type Node } from "prosemirror-model";
import { TableMap } from "prosemirror-tables";
import { childrenOf, isSimple, sectionsOf } from "../markdown/html";
import { schema } from "../markdown/schema";

const { nodes } = schema;

/** A cell with its place. Merged cells cover several rows or columns. */
export interface Cell {
  node: Node;
  top: number;
  left: number;
  rowspan: number;
  colspan: number;
}
export interface Grid {
  /** The rows of the table, or null for new ones. */
  rows: (Node | null)[];
  cells: Cell[];
  width: number;
  /** The widths of the columns, if the author gave them. */
  cols: string[] | null;
}
export interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
export type Axis = "row" | "column";

const NAMES = {
  row: { start: "top", span: "rowspan", other: "left", otherSpan: "colspan" },
  column: { start: "left", span: "colspan", other: "top", otherSpan: "rowspan" },
} as const;

export function gridOf(table: Node): Grid {
  const { map, width, height } = TableMap.get(table);
  const cells: Cell[] = [];
  for (let index = 0; index < map.length; index += 1) {
    const [top, left] = [Math.floor(index / width), index % width];
    const position = map[index];
    if ((left > 0 && map[index - 1] === position) || (top > 0 && map[index - width] === position)) continue;
    const node = table.nodeAt(position);
    if (node) cells.push({ node, top, left, rowspan: node.attrs.rowspan as number, colspan: node.attrs.colspan as number });
  }
  const rows = Array.from({ length: height }, (_, row) => table.child(row));
  return { rows, cells, width, cols: table.attrs.cols as string[] | null };
}

export const countOf = (grid: Grid, axis: Axis) => (axis === "row" ? grid.rows.length : grid.width);

const isHeader = ({ node }: Cell) => node.type === nodes.table_header;
function isHeaderLine({ cells }: Grid, axis: Axis, index: number): boolean {
  const { start, span } = NAMES[axis];
  const line = cells.filter((cell) => cell[start] <= index && cell[start] + cell[span] > index);
  return line.length > 0 && line.every(isHeader);
}
/** Whether the first row or column has only headers. */
export const hasHeader = (grid: Grid, axis: Axis) => isHeaderLine(grid, axis, 0) && (axis === "row" || grid.rows.length > 1);

/** The table that a grid stands for. Rows and cells that did not change stay the same nodes. */
export function toTable(table: Node, { rows, cells, cols }: Grid): Node {
  const inRows: Node[][] = rows.map(() => []);
  for (const { node, top, rowspan, colspan } of [...cells].sort((a, b) => a.left - b.left)) {
    const isKept = node.attrs.rowspan === rowspan && node.attrs.colspan === colspan;
    inRows[top].push(isKept ? node : node.type.create({ ...node.attrs, rowspan, colspan, colwidth: null }, node.content));
  }
  const next = rows.map((row, index) => {
    const own = inRows[index];
    const isKept = row?.childCount === own.length && own.every((cell, column) => cell === row.child(column));
    return isKept && row ? row : nodes.table_row.create(row?.attrs, own);
  });
  const isKept = cols === table.attrs.cols && next.length === table.childCount && next.every((row, index) => row === table.child(index));
  if (isKept) return table;
  const result = table.type.create({ ...table.attrs, cols }, Fragment.from(next));
  // Merged cells may have joined the head or the foot with other rows.
  const sections = sectionsOf(result);
  const known = next.map((row, index) => (row.attrs.section === sections[index] ? row : (withSection(row, null) as Node)));
  return result.copy(Fragment.from(known));
}

/** The side of the text in a column. */
const sideOf = ({ cells }: Grid, column: number) =>
  cells.find(({ node, left, colspan }) => left === column && colspan === 1 && node.attrs.align)?.node.attrs.align ?? null;

/** Whether a new cell between two others, or after the last one, goes on with their headers. */
function isInHeader(grid: Grid, axis: Axis, index: number, place: number): boolean {
  const isAt = (line: number) => {
    const [top, left] = axis === "row" ? [line, place] : [place, line];
    return grid.cells.some((cell) => isHeader(cell) && isIn(cell, { top, bottom: top + 1, left, right: left + 1 }));
  };
  return isAt(index - 1) && (index < countOf(grid, axis) ? isAt(index) : !isHeaderLine(grid, axis, index - 1));
}

/** Adds a row or a column, empty or as a copy of the one before it. Merged cells around it grow. */
export function insertLine(grid: Grid, axis: Axis, index: number, isCopy = false): Grid {
  const { start, span, other, otherSpan } = NAMES[axis];
  const covered = new Set<number>();
  const cells: Cell[] = [];
  for (const cell of grid.cells) {
    const end = cell[start] + cell[span];
    const isAround = cell[start] < index && (end > index || (isCopy && end === index && cell[span] > 1));
    if (isAround) for (let place = 0; place < cell[otherSpan]; place += 1) covered.add(cell[other] + place);
    cells.push(isAround ? { ...cell, [span]: cell[span] + 1 } : cell[start] >= index ? { ...cell, [start]: cell[start] + 1 } : cell);
    if (isCopy && !isAround && end === index) cells.push({ ...cell, [start]: index });
  }
  for (let place = 0; place < countOf(grid, axis === "row" ? "column" : "row") && !isCopy; place += 1) {
    if (covered.has(place)) continue;
    const type = isInHeader(grid, axis, index, place) ? nodes.table_header : nodes.table_cell;
    const node = type.create(axis === "row" ? { align: sideOf(grid, place) } : null, nodes.paragraph.create());
    cells.push({ node, top: index, left: index, rowspan: 1, colspan: 1, [other]: place });
  }
  const added = <Item>(items: readonly Item[], item: Item) => [...items.slice(0, index), item, ...items.slice(index)];
  if (axis === "row") return { ...grid, rows: added(grid.rows, null), cells };
  const width = isCopy ? (grid.cols?.[index - 1] ?? "") : "";
  return { ...grid, width: grid.width + 1, cells, cols: grid.cols && added(grid.cols, width) };
}

/** Removes a row or a column. Merged cells that reach over it shrink. */
export function removeLine(grid: Grid, axis: Axis, index: number): Grid {
  const { start, span } = NAMES[axis];
  const cells = grid.cells.flatMap((cell) => {
    if (cell[start] > index) return [{ ...cell, [start]: cell[start] - 1 }];
    if (cell[start] + cell[span] <= index) return [cell];
    return cell[span] > 1 ? [{ ...cell, [span]: cell[span] - 1 }] : [];
  });
  const rest = <Item>(items: readonly Item[]) => items.filter((_, other) => other !== index);
  if (axis === "row") return { ...grid, rows: rest(grid.rows), cells };
  return { ...grid, width: grid.width - 1, cells, cols: grid.cols && rest(grid.cols) };
}

const isCut = (grid: Grid, axis: Axis, gap: number) => {
  const { start, span } = NAMES[axis];
  return grid.cells.some((cell) => cell[start] < gap && cell[start] + cell[span] > gap);
};

/** The rows or columns that merged cells hold together with this one. */
export function groupAt(grid: Grid, axis: Axis, index: number): [start: number, end: number] {
  let start = index;
  let end = index + 1;
  while (isCut(grid, axis, start)) start -= 1;
  while (isCut(grid, axis, end)) end += 1;
  return [start, end];
}

/** Moves a row or a column to a gap between others, with those that merged cells hold together. */
export function moveLine(grid: Grid, axis: Axis, index: number, gap: number): Grid {
  const [start, end] = groupAt(grid, axis, index);
  let place = gap;
  while (isCut(grid, axis, place)) place += gap > index ? 1 : -1;
  if (place >= start && place <= end) return grid;
  const all = Array.from({ length: countOf(grid, axis) }, (_, line) => line);
  const moved = all.slice(start, end);
  const isBefore = (line: number) => line < place && !(line >= start && line < end);
  const isAfter = (line: number) => line >= place && !(line >= start && line < end);
  const order = [...all.filter(isBefore), ...moved, ...all.filter(isAfter)];
  const name = NAMES[axis].start;
  const to = order.reduce<number[]>((found, line, next) => ((found[line] = next), found), []);
  const cells = grid.cells.map((cell) => ({ ...cell, [name]: to[cell[name]] }));
  if (axis === "row") return { ...grid, cells, rows: order.map((line) => grid.rows[line]) };
  return { ...grid, cells, cols: grid.cols && order.map((line) => grid.cols?.[line] ?? "") };
}

const isIn = (cell: Cell, { top, bottom, left, right }: Rect) =>
  cell.top < bottom && cell.top + cell.rowspan > top && cell.left < right && cell.left + cell.colspan > left;

/** A rectangle that no merged cell reaches out of. */
export function around(grid: Grid, rect: Rect): Rect {
  let result = rect;
  for (;;) {
    const cells = grid.cells.filter((cell) => isIn(cell, result));
    const next = {
      top: Math.min(...cells.map(({ top }) => top)),
      left: Math.min(...cells.map(({ left }) => left)),
      bottom: Math.max(...cells.map(({ top, rowspan }) => top + rowspan)),
      right: Math.max(...cells.map(({ left, colspan }) => left + colspan)),
    };
    if (JSON.stringify(next) === JSON.stringify(result)) return next;
    result = next;
  }
}

const isEmpty = (cell: Node) => isSimple(cell) && !cell.child(0).content.size;

/** Makes one cell of a rectangle. The content of all goes into it, so nothing is lost. */
export function mergeIn(grid: Grid, rect: Rect): Grid {
  const { top, bottom, left, right } = around(grid, rect);
  const inside = grid.cells.filter((cell) => isIn(cell, { top, bottom, left, right }));
  const first = inside.find((cell) => cell.top === top && cell.left === left);
  if (!first || inside.length < 2) return grid;
  const filled = inside.filter(({ node }) => !isEmpty(node));
  const content = filled.reduce((all, { node }) => all.append(node.content), Fragment.empty);
  const node = first.node.type.create(first.node.attrs, content.size ? content : first.node.content);
  const merged = { node, top, left, rowspan: bottom - top, colspan: right - left };
  return { ...grid, cells: [...grid.cells.filter((cell) => !inside.includes(cell)), merged] };
}

/** Makes single cells of a merged one. The first keeps the content. */
export function splitAt(grid: Grid, row: number, column: number): Grid {
  const cell = grid.cells.find((other) => isIn(other, { top: row, bottom: row + 1, left: column, right: column + 1 }));
  if (!cell || (cell.rowspan === 1 && cell.colspan === 1)) return grid;
  const parts: Cell[] = [];
  for (let top = cell.top; top < cell.top + cell.rowspan; top += 1) {
    for (let left = cell.left; left < cell.left + cell.colspan; left += 1) {
      const isFirst = top === cell.top && left === cell.left;
      const { type, attrs } = cell.node;
      const node = isFirst ? cell.node : type.create({ align: attrs.align }, nodes.paragraph.create());
      parts.push({ node, top, left, rowspan: 1, colspan: 1 });
    }
  }
  return { ...grid, cells: [...grid.cells.filter((other) => other !== cell), ...parts] };
}

const asType = (cell: Cell, isOn: boolean): Cell => {
  const type = isOn ? nodes.table_header : nodes.table_cell;
  return cell.node.type === type ? cell : { ...cell, node: type.create(cell.node.attrs, cell.node.content) };
};

/** Switches the headers in the first row or column on or off. */
export function setHeader(grid: Grid, axis: Axis, isOn: boolean): Grid {
  const other: Axis = axis === "row" ? "column" : "row";
  const isCorner = hasHeader(grid, other);
  const cells = grid.cells.map((cell) => {
    if (cell[NAMES[axis].start] !== 0) return cell;
    return asType(cell, isOn || (isCorner && cell[NAMES[other].start] === 0));
  });
  const rows = axis === "row" ? grid.rows.map((row) => withSection(row, null)) : grid.rows;
  return { ...grid, cells, rows };
}

const withSection = (row: Node | null, section: string | null) =>
  !row || row.attrs.section === section ? row : row.type.create({ ...row.attrs, section }, row.content);

/** The form of Markdown's own tables: the first row is the header, and a column has one side. */
export function regular(grid: Grid): Grid {
  const sides = Array.from({ length: grid.width }, (_, column) => sideOf(grid, column) as string | null);
  const cells = grid.cells.map((cell) => {
    const next = asType(cell, cell.top === 0);
    if (cell.colspan > 1 || next.node.attrs.align === sides[cell.left]) return next;
    return { ...next, node: next.node.type.create({ ...next.node.attrs, align: sides[cell.left] }, next.node.content) };
  });
  return { ...grid, cells };
}

/** After rows or columns were added or moved, the headers of a table are again in its first ones. */
export function keepHeaders(next: Grid, before: Grid): Grid {
  let { cells } = next;
  for (const axis of ["row", "column"] as const) {
    if (!hasHeader(before, axis)) continue;
    const { start, other } = NAMES[axis];
    const isOtherOn = hasHeader(before, axis === "row" ? "column" : "row");
    const first = new Set(before.cells.filter((cell) => cell[start] === 0).map(({ node }) => node));
    const second = before.cells.filter((cell) => cell[start] === 1);
    const isAlone = !second.length || !second.every(isHeader);
    cells = cells.map((cell) => {
      if (cell[start] === 0) return asType(cell, true);
      const isOld = isAlone && first.has(cell.node) && !(isOtherOn && cell[other] === 0);
      return isOld ? asType(cell, false) : cell;
    });
  }
  // A head is at the start, and a foot at the end.
  const { rows } = next;
  const isHead = (row: Node | null) => row?.attrs.section === "thead";
  const isFoot = (row: Node | null) => row?.attrs.section === "tfoot";
  const head = rows.findIndex((row) => !isHead(row));
  const foot = rows.findLastIndex((row) => !isFoot(row)) + 1;
  const kept = rows.map((row, index) => {
    const isMisplaced = (isHead(row) && index >= head && head >= 0) || (isFoot(row) && index < foot);
    return isMisplaced ? withSection(row, null) : row;
  });
  return { ...next, cells, rows: kept };
}
