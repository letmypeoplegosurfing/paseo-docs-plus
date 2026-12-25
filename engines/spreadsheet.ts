// Turns sheets into workbooks that the sheet engine reads. SheetJS reads values, formats and
// merged cells, but no colors and fonts. It runs in a worker inside the viewer's frame.
import { read, utils, write } from "@e965/xlsx";
import { decode } from "./decode";

export function convert(bytes: Uint8Array): { bytes: Uint8Array; note: string } {
  const options = { cellNF: true, cellStyles: true };
  const isText = !bytes.subarray(0, 1000).includes(0) && !(bytes[0] === 0x50 && bytes[1] === 0x4b);
  const workbook = isText
    ? read(decode(bytes), { ...options, type: "string" })
    : read(bytes, options);
  for (const sheet of Object.values(workbook.Sheets)) {
    for (const [name, cell] of Object.entries(sheet)) {
      // Without a stored result, the cell would look empty.
      if (name[0] !== "!" && cell.f && cell.v === undefined) {
        sheet[name] = { t: "s", v: `=${cell.f}` };
      }
    }
    if (sheet["!cols"] || !sheet["!ref"]) continue;
    const { s: start, e: end } = utils.decode_range(sheet["!ref"]);
    sheet["!cols"] = [];
    for (let column = start.c; column <= end.c; column += 1) {
      let width = 8;
      for (let row = start.r; row <= Math.min(end.r, start.r + 1000); row += 1) {
        const cell = sheet[utils.encode_cell({ r: row, c: column })];
        const text = String(cell?.w ?? cell?.v ?? "");
        // Letters of East Asia take the place of two others.
        for (const line of text.split("\n")) {
          width = Math.max(width, line.replace(/[\u1100-\uffdc]/g, "  ").length + 2);
        }
      }
      sheet["!cols"][column] = { wch: Math.min(60, width) };
    }
  }
  const output = write(workbook, { type: "array", bookType: "xlsx", compression: true });
  return { bytes: new Uint8Array(output), note: "simplified" };
}
