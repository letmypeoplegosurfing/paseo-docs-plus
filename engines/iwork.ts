// Turns Keynote and Pages files into drawings that a browser shows. Apple does not document the
// formats, so this only has the text, tables, charts and pictures that the library recognizes.
import { parseIworkDocument } from "@file-viewer/renderer-iwork/parser";
import type { Drawings } from "./drawings";

type Document = Awaited<ReturnType<typeof parseIworkDocument>>;
type Scene = Document["scenes"][number];
type Block = Scene["blocks"][number];
type Table = Scene["tables"][number];
type Item = Scene["objects"][number];
type Chart = NonNullable<Item["chart"]>;

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);
/** Control characters and the letter for objects mark places that only Apple's programs know. */
const clean = (text: string) =>
  escape(text.replace(/[\v\u2028]/g, "\n").replace(/[\0-\x08\x0c-\x1f\ufffc]/g, ""));
const css = (rules: Record<string, string | number | undefined | false>) =>
  escape(
    Object.entries(rules)
      .filter(([, value]) => value !== undefined && value !== false && value !== "")
      .map(([name, value]) => `${name}:${String(value).replace(/[;{}]/g, "")}`)
      .join(";"),
  );
const px = (value?: number) => (value === undefined ? undefined : `${value}px`);
const place = ({ x, y, width, height, zIndex }: Partial<Item>) => ({
  position: "absolute",
  left: px(x),
  top: px(y),
  width: px(width),
  height: px(height),
  "z-index": zIndex,
});
const font = (family?: string) => family && `'${family.replace(/['\\]/g, "")}',sans-serif`;

const looksOf = ({ color, bold, italic }: { color?: string; bold?: boolean; italic?: boolean }) => ({
  color,
  "font-weight": bold === undefined ? undefined : bold ? 700 : 400,
  "font-style": italic && "italic",
});

function drawBlock(block: Block) {
  const { fontSize = 16, align, verticalAlign, letterSpacing, lineHeight = 1.15, padding } = block;
  const paragraphs = block.paragraphs?.length
    ? block.paragraphs
    : block.text.split("\n").map((text) => ({ runs: [{ text }] }) as NonNullable<Block["paragraphs"]>[number]);
  const lines = paragraphs.map((paragraph) => {
    const { runs, bullet, marker, spaceBefore, spaceAfter } = paragraph;
    const text = runs
      .map((run) => `<span style="${css(looksOf(run))}">${clean(run.text)}</span>`)
      .join("");
    const indent = marker?.textIndent ?? 42;
    const label =
      bullet &&
      `<span style="${css({ position: "absolute", left: px(-indent), "font-size": marker?.scale && `${marker.scale}em` })}">${clean(marker?.label ?? "•")}</span>`;
    return `<p style="${css({
      ...looksOf(paragraph),
      position: "relative",
      margin: `${spaceBefore ?? 0}px 0 ${spaceAfter ?? 0}px ${bullet ? (marker?.labelIndent ?? 0) + indent : 0}px`,
    })}">${label || ""}${text || "<br>"}</p>`;
  });
  return `<div style="${css({
    ...place(block),
    ...looksOf(block),
    display: "flex",
    "flex-direction": "column",
    "justify-content": { top: "flex-start", middle: "center", bottom: "flex-end" }[verticalAlign ?? "top"],
    "box-sizing": "border-box",
    padding: padding && `${padding.top}px ${padding.right}px ${padding.bottom}px ${padding.left}px`,
    "font-size": px(fontSize),
    "font-family": font(block.fontFamily),
    "text-align": align,
    "letter-spacing": letterSpacing && `${letterSpacing}em`,
    "line-height": lineHeight,
    "white-space": "pre-wrap",
    "overflow-wrap": "break-word",
  })}">${lines.join("")}</div>`;
}

function drawTable(table: Table, position: string) {
  const { rows, merges = [], columnWidths = [], rowHeights = [], headerRows = 0 } = table;
  const covered = new Set<string>();
  const spans = new Map<string, string>();
  for (const { row, col, rowspan, colspan } of merges) {
    spans.set(`${row}:${col}`, ` rowspan="${Number(rowspan)}" colspan="${Number(colspan)}"`);
    for (let y = row; y < row + rowspan; y += 1) {
      for (let x = col; x < col + colspan; x += 1) if (y !== row || x !== col) covered.add(`${y}:${x}`);
    }
  }
  const body = rows.map((cells, y) => {
    const columns = cells.map((text, x) => {
      if (covered.has(`${y}:${x}`)) return "";
      const isHeader = y < headerRows || x < (table.headerColumns ?? 0);
      const isNumber = !isHeader && text !== "" && Number.isFinite(Number(text));
      const style = css({
        padding: "4px 6px",
        border: `1px solid ${table.borderColor ?? "#bbb"}`,
        background: isHeader && (y < headerRows ? table.headerRowBackground : table.headerColumnBackground),
        "font-weight": isHeader && 700,
        "text-align": isNumber && "right",
      });
      return `<td${spans.get(`${y}:${x}`) ?? ""} style="${style}">${clean(text)}</td>`;
    });
    return `<tr style="${css({ height: px(rowHeights[y]) })}">${columns.join("")}</tr>`;
  });
  const columns = columnWidths.map((width) => `<col style="width:${Number(width)}px">`).join("");
  const style = css({
    "border-collapse": "collapse",
    "font-size": px(table.fontSize ?? 14),
    "font-family": font(table.fontFamily),
  });
  return `<table style="${position};${style}"><colgroup>${columns}</colgroup><tbody>${body.join("")}</tbody></table>`;
}

const COLORS = ["#0b9fe8", "#58d52f", "#f5a623", "#9b59b6", "#ef4444", "#14b8a6"];
function drawChart({ type, categories, series }: Chart, width: number, height: number) {
  const values = series.flatMap((one) => one.values).filter(Number.isFinite);
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  const size = Math.max(9, Math.min(width, height) / 22);
  const left = size * 4;
  const bottom = height - size * 3.2;
  const top = size;
  const yOf = (value: number) => bottom - ((value - low) / (high - low || 1)) * (bottom - top);
  const group = (width - left) / categories.length;
  const number = new Intl.NumberFormat("en", { maximumFractionDigits: 1, notation: "compact" });
  const text = (x: number, y: number, label: string, anchor: string) =>
    `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" fill="#666">${clean(label)}</text>`;
  const grid = [0, 0.25, 0.5, 0.75, 1].map((part) => {
    const value = low + (high - low) * part;
    return `<path d="M${left} ${yOf(value)}H${width}" stroke="#ccc"/>${text(left - size / 2, yOf(value) + size / 3, number.format(value), "end")}`;
  });
  const names = categories.map((name, index) =>
    text(left + group * (index + 0.5), bottom + size * 1.3, name, "middle"),
  );
  const shapes = series.map((one, at) => {
    const color = COLORS[at % COLORS.length];
    const legend = `<rect x="${left + (at * (width - left)) / series.length}" y="${height - size * 1.2}" width="${size}" height="${size}" fill="${color}"/>${text(left + (at * (width - left)) / series.length + size * 1.4, height - size * 0.3, one.name, "start")}`;
    const points = one.values.map((value, index) => [index, Number(value) || 0] as const);
    if (type === "line") {
      const line = points.map(([index, value]) => `${left + group * (index + 0.5)},${yOf(value)}`);
      return `<polyline points="${line.join(" ")}" fill="none" stroke="${color}" stroke-width="${size / 4}"/>${legend}`;
    }
    const bar = (group * 0.8) / series.length;
    const bars = points.map(([index, value]) => {
      const ends = [yOf(value), yOf(0)];
      return `<rect x="${left + group * (index + 0.1) + bar * at}" y="${Math.min(...ends)}" width="${bar * 0.92}" height="${Math.abs(ends[0] - ends[1])}" fill="${color}"/>`;
    });
    return bars.join("") + legend;
  });
  return `<svg width="${width}" height="${height}" font-family="sans-serif">${grid.join("")}${names.join("")}${shapes.join("")}</svg>`;
}

function drawItem(item: Item, position: string, pictures: Drawings["pictures"]) {
  const { id, kind, bytes, mimeType = "", chart, width, height, text } = item;
  if (kind === "chart" && chart?.categories.length && chart.series.length) {
    return `<div style="${position}">${drawChart(chart, width, height)}</div>`;
  }
  if (bytes?.length && /^image\/(png|jpeg|gif|webp|bmp|tiff|heic|svg\+xml)$/.test(mimeType)) {
    pictures[id] = { bytes, type: mimeType };
    return `<img src="blob:${escape(id)}" style="${position}">`;
  }
  // The file does not tell what a shape looks like, but its place helps to read the slide.
  if (kind === "table" || !height || !width) return "";
  const box = css({ border: "1px solid #bbb", "border-radius": "4px", "box-sizing": "border-box" });
  return `<div style="${position};${box}">${clean(text ?? "")}</div>`;
}

/** Text in light colors needs a dark slide, because the library does not know the background. */
function isLight(color = "") {
  const [red = 0, green = 0, blue = 0] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return /^rgb/.test(color) && red * 0.3 + green * 0.6 + blue * 0.1 > 200;
}

function drawSlide(scene: Scene, pictures: Drawings["pictures"]) {
  const { width, height, blocks, tables, objects } = scene;
  const written = blocks.filter(({ text }) => text.trim());
  const isDark = written.length > 0 && written.every(({ color }) => isLight(color));
  const items = objects.map((item) =>
    drawItem(
      item,
      css({ ...place(item), transform: item.angle && `rotate(${item.angle}rad)` }),
      pictures,
    ),
  );
  const html = [
    ...items,
    ...tables.map((table) => drawTable(table, css(place(table)))),
    ...written.map((block) => drawBlock({ ...block, zIndex: block.zIndex ?? 2 })),
  ].join("");
  return {
    width,
    height,
    html: `<div style="position:absolute;inset:0;color:#000;background:${isDark ? "#222" : "#fff"}">${html}</div>`,
  };
}

/** The library cannot tell where the text of a page breaks, so all of it becomes one long page. */
function drawText({ scenes, preview }: Document, pictures: Drawings["pictures"]) {
  const parts = scenes.flatMap((scene) => {
    const loose = "max-width:100%;margin:12px 0";
    return [
      ...scene.blocks.flatMap(({ text }) =>
        text.split("\n").map((line) => `<p style="margin:0 0 0.6em">${clean(line) || "<br>"}</p>`),
      ),
      ...scene.tables.map((table) => drawTable(table, loose)),
      ...scene.objects
        .filter(({ kind, bytes, text }) => kind === "chart" || bytes?.length || text?.trim())
        .map((item) => drawItem(item, loose, pictures)),
    ];
  });
  const { width = 595, height = 842 } = scenes[0] ?? {};
  const pages: Drawings["pages"] = [
    {
      width: 794,
      html: `<div style="padding:72px;font:16px/1.6 system-ui,sans-serif;color:#000;white-space:pre-wrap;overflow-wrap:break-word">${parts.join("")}</div>`,
    },
  ];
  // Pages stores a picture of the first page, if its settings say so.
  if (preview?.bytes.length) {
    pictures.preview = { bytes: preview.bytes, type: preview.mimeType };
    pages.unshift({
      width: 794,
      height: Math.round((794 * height) / width),
      html: '<img src="blob:preview" style="width:100%;height:100%;object-fit:contain">',
    });
  }
  return pages;
}

export async function convert(bytes: Uint8Array, extension: string): Promise<Drawings> {
  const document = await parseIworkDocument(bytes.buffer as ArrayBuffer, extension);
  const pictures: Drawings["pictures"] = {};
  const pages =
    extension === "key"
      ? document.scenes.map((scene) => drawSlide(scene, pictures))
      : drawText(document, pictures);
  return { pages, pictures, note: "simplified" };
}
