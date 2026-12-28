import { decodeNamedCharacterReference } from "decode-named-character-reference";

export const decodeEntities = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z][a-z\d]*));/gi, (entity, decimal, hex, name) => {
    if (name) return decodeNamedCharacterReference(name as string) || entity;
    const code = Number.parseInt((decimal ?? hex) as string, decimal ? 10 : 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : entity;
  });

export const asHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, " ");

/** The text of simple HTML without its tags. */
export const wordsOf = (html: string) => decodeEntities(html.replace(/<[^<>]*>/g, ""));

/** Attributes of tables, cells and images that are kept, by the names of their elements. */
export const KEPT: Record<string, string[]> = {
  table: ["align", "border", "cellpadding", "cellspacing", "summary", "width"],
  tr: ["valign"],
  td: ["abbr", "bgcolor", "height", "nowrap", "scope", "style", "valign", "width"],
  img: ["align", "border", "height", "hspace", "vspace", "width"],
};
const NAMES = [...new Set(Object.values(KEPT).flat())].join("|");
export const isMore = (text = "") => new RegExp(`^(?: (?:${NAMES})(?:="[^"<>\\n]*")?)*$`).test(text);

/** The attributes in a tag or in `more`, in small letters. */
export function attributesOf(source: string): Record<string, string> {
  const found = source.matchAll(/\s([a-z][a-z\d:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gi);
  return Object.fromEntries([...found].map(([, name, a, b, c]) => [name.toLowerCase(), decodeEntities(a ?? b ?? c ?? "")]));
}
