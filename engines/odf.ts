// Prepares OpenDocument files for the engine. It runs in a worker inside the viewer's frame.
import { strFromU8, unzipSync, zipSync } from "fflate";

/** Where programs write a document type. It can only follow declarations and comments. */
const PARTS = ["META-INF/manifest.xml", "content.xml", "styles.xml", "meta.xml", "settings.xml"];
const HEAD = 10_000;
const DOCTYPE =
  /^((?:\u00ef\u00bb\u00bf)?(?:\s|<\?(?:(?!\?>)[^])*\?>|<!--(?:(?!-->)[^])*-->)*)<!DOCTYPE(?:[^[>"']|"[^"]*"|'[^']*')*(?:\[(?:[^\]"']|"[^"]*"|'[^']*')*\]\s*)?>/;

/**
 * The engine refuses files with a document type. macOS and old versions of OpenOffice write one that
 * nobody needs. It is only taken out and never read, so nothing that it declares or refers to has
 * an effect, and a file that uses such declarations still does not open.
 */
export function withoutDoctypes(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return bytes;
  const parts = unzipSync(bytes, { filter: ({ name }) => PARTS.includes(name) });
  const changed: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(parts)) {
    // As Latin-1, every byte is a letter.
    const [found, before] = DOCTYPE.exec(strFromU8(content.subarray(0, HEAD), true)) ?? [];
    if (found === undefined) continue;
    const next = content.slice(found.length - before.length);
    next.set(content.subarray(0, before.length));
    changed[name] = next;
  }
  return Object.keys(changed).length ? zipSync({ ...unzipSync(bytes), ...changed }, { level: 1 }) : bytes;
}

export const convert = (bytes: Uint8Array) => ({ bytes: withoutDoctypes(bytes) });
