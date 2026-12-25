declare const navigator: { language: string };

/** Excel in Korea, Japan and China writes CSV files in the encoding of its country. */
export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {}
  const encodings = ["euc-kr", "shift_jis", "gb18030", "windows-1252"];
  // The languages of the app come first, because most bytes are valid in several encodings.
  const [language] = navigator.language.split("-");
  const own = { ko: "euc-kr", ja: "shift_jis", zh: "gb18030" }[language];
  if (own) encodings.unshift(own);
  for (const encoding of encodings) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {}
  }
  return new TextDecoder().decode(bytes);
}
