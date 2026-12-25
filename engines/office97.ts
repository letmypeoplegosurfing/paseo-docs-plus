// Turns files of Office 97 to 2003 into those of today, which the engines draw. It runs in a
// worker inside the viewer's frame.
import { Ream } from "reamkit";

/** Whether the program has scrambled the text with a password. The library would show nothing. */
function isProtected(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Parts of the container start at multiples of 512.
  for (let at = 512; at + 64 < bytes.length; at += 512) {
    const start = view.getUint16(at, true);
    // [MS-DOC] FibBase: the flag fEncrypted.
    if (start === 0xa5ec) return (bytes[at + 11] & 1) === 1;
    if (start !== 0x0809 || view.getUint16(at + 4, true) !== 0x0600) continue;
    // [MS-XLS]: the record FilePass comes before those that describe the workbook.
    for (let next = at; next + 4 < at + 512; next += 4 + view.getUint16(next + 2, true)) {
      const record = view.getUint16(next, true);
      if (record === 0x2f) return true;
      if (record === 0x85) return false;
    }
    return false;
  }
  return false;
}

export async function convert(bytes: Uint8Array, extension: string): Promise<{ bytes: Uint8Array }> {
  if (isProtected(bytes)) throw new Error("It has a password");
  const target = extension === "xls" || extension === "xlt" ? "xlsx" : "docx";
  const { bytes: converted } = await Ream.parse(bytes).convertWithReport(target);
  return { bytes: converted };
}
