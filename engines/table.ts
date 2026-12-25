// Prepares sheets for the sheet engine. It runs in a worker inside the viewer's frame.
import { strToU8, unzipSync, zipSync } from "fflate";
import { decode } from "./decode";
import { withoutDoctypes } from "./odf";

/** Rows that fit into a workbook. */
const MAX_ROWS = 1_048_576;

export function convert(bytes: Uint8Array, extension: string): { bytes: Uint8Array; note?: string } {
  if (extension === "csv" || extension === "tsv" || extension === "tab") {
    return fromText(decode(bytes), extension === "csv" ? undefined : "\t");
  }
  return extension === "ods" || extension === "ots" ? { bytes: withoutDoctypes(bytes) } : showFormulas(bytes);
}

/** The character outside quotes that splits the first lines into the most columns. */
function findDelimiter(text: string): string {
  const start = text.slice(0, 20_000).replace(/"(?:[^"]|"")*"/g, "");
  const lines = start.split(/\r\n|\r|\n/).slice(0, 20).filter(Boolean);
  let best = ",";
  let most = 0;
  for (const delimiter of [",", ";", "\t", "|"]) {
    const counts = lines.map((line) => line.split(delimiter).length - 1);
    const fewest = Math.min(...counts);
    if (fewest > most) [best, most] = [delimiter, fewest];
  }
  return best;
}

function* rowsOf(text: string, delimiter: string): Generator<string[]> {
  let row: string[] = [];
  let at = 0;
  while (at <= text.length) {
    let field = "";
    if (text[at] === '"') {
      let from = at + 1;
      for (;;) {
        const end = text.indexOf('"', from);
        if (end < 0) {
          field += text.slice(from);
          at = text.length;
          break;
        }
        field += text.slice(from, end);
        at = end + 1;
        if (text[at] !== '"') break;
        field += '"';
        from = at + 1;
      }
    }
    // Also what follows a closing quote.
    const from = at;
    while (at < text.length && text[at] !== delimiter && text[at] !== "\n" && text[at] !== "\r") {
      at += 1;
    }
    row.push(field + text.slice(from, at));
    if (text[at] === delimiter) {
      at += 1;
      continue;
    }
    if (at < text.length || row.length > 1 || row[0]) yield row;
    row = [];
    at += text[at] === "\r" && text[at + 1] === "\n" ? 2 : 1;
  }
}

const NUMBER = /^\s*[-+(]?[\p{Sc}]?\s*[\d.,]*\d[\d.,]*\s*[%)]?\s*$/u;

const escape = (text: string) =>
  text
    .replace(/[&<>]/g, (letter) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[letter] ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");

function columnName(index: number): string {
  const rest = Math.floor(index / 26);
  return (rest ? columnName(rest - 1) : "") + String.fromCharCode(65 + (index % 26));
}

/** Every value stays the text that the file has, so zeros at the start and long ids survive. */
function fromText(text: string, delimiter = findDelimiter(text)) {
  const widths: number[] = [];
  const names: string[] = [];
  const parts: Uint8Array[] = [];
  let xml = "";
  let count = 0;
  let isCut = false;
  let hasHeader = false;
  for (const row of rowsOf(text, delimiter)) {
    if (count === MAX_ROWS) {
      isCut = true;
      break;
    }
    count += 1;
    if (count === 1) hasHeader = row.every((field) => field && !NUMBER.test(field));
    xml += `<row r="${count}">`;
    for (let index = 0; index < row.length; index += 1) {
      const field = row[index];
      names[index] ??= columnName(index);
      if (!field) continue;
      if (count <= 1000) {
        // Letters of East Asia take the place of two others.
        const width = field.replace(/[\u1100-\uffdc]/g, "  ").length + 2;
        widths[index] = Math.min(60, Math.max(widths[index] ?? 8, width));
      }
      const style = NUMBER.test(field) ? ' s="1"' : "";
      xml += `<c r="${names[index]}${count}" t="inlineStr"${style}><is><t xml:space="preserve">${escape(field)}</t></is></c>`;
    }
    xml += "</row>";
    if (xml.length > 1_000_000) {
      parts.push(strToU8(xml));
      xml = "";
    }
  }
  const columns = names
    .map((_, index) => `<col min="${index + 1}" max="${index + 1}" width="${widths[index] ?? 8}" customWidth="1"/>`)
    .join("");
  const freeze = hasHeader && count > 1
    ? '<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>'
    : '<sheetView workbookViewId="0"/>';
  const start = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}"><sheetViews>${freeze}</sheetViews><cols>${columns}</cols><sheetData>`;
  const sheet = join([strToU8(names.length ? start : start.replace("<cols></cols>", "")), ...parts, strToU8(`${xml}</sheetData></worksheet>`)]);
  return {
    bytes: zipSync({ ...WORKBOOK, "xl/worksheets/sheet1.xml": sheet }, { level: 1 }),
    note: isCut ? "cut" : undefined,
  };
}

function join(parts: Uint8Array[]): Uint8Array {
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const WORKBOOK = {
  "[Content_Types].xml": strToU8(
    `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/></Types>`,
  ),
  "_rels/.rels": strToU8(
    `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  ),
  "xl/workbook.xml": strToU8(
    `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  ),
  "xl/_rels/workbook.xml.rels": strToU8(
    `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
  ),
  "xl/styles.xml": strToU8(
    `<styleSheet xmlns="${MAIN}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" applyAlignment="1"><alignment horizontal="right"/></xf></cellXfs></styleSheet>`,
  ),
};

// `<c r="A1" s="2"><f>SUM(B1:B3)</f><v></v></c>`
const EMPTY_FORMULA =
  /<c\b([^>]*)>(<f\b[^>]*>([^<]+)<\/f>)(?:<v\s*\/>|<v>\s*<\/v>)?<\/c>/g;

/** Libraries such as openpyxl save formulas without results. Those cells would look empty. */
function showFormulas(bytes: Uint8Array) {
  // Files with a password are no ZIP archives. The engine tells what is wrong with others.
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { bytes };
  const isSheet = (name: string) => /^xl\/worksheets\/[^/]+\.xml$/.test(name);
  const sheets = unzipSync(bytes, { filter: ({ name }) => isSheet(name) });
  const changed: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(sheets)) {
    // A longer text than this cannot be built.
    if (content.length > 400_000_000) continue;
    const xml = new TextDecoder().decode(content);
    const next = xml.replace(EMPTY_FORMULA, (_, attributes: string, formula: string, text: string) => {
      const others = attributes.replace(/\st="[^"]*"/, "");
      return `<c${others} t="str">${formula}<v>=${text}</v></c>`;
    });
    if (next !== xml) changed[name] = strToU8(next);
  }
  if (!Object.keys(changed).length) return { bytes };
  return { bytes: zipSync({ ...unzipSync(bytes), ...changed }, { level: 1 }), note: "formulas" };
}
