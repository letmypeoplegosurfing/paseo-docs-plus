import { open } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { GOOGLE_PAGES } from "../shared/google";

const MAX_BYTES = 100_000;
/** Everything else in the file stays unread, above all the address of the account. */
const linkFile = z.object({
  doc_id: z.string().regex(/^[\w-]{10,200}$/),
  resource_key: z
    .string()
    .regex(/^[\w-]{1,200}$/)
    .optional()
    .catch(undefined),
});

/** The address of the document that a .gdoc, .gsheet or .gslides file links to. */
export async function readGoogleLink(input: { path: string }): Promise<{ url: string | null }> {
  const extension = path.extname(input.path).slice(1).toLowerCase();
  const isKnown = Object.hasOwn(GOOGLE_PAGES, extension);
  if (!path.isAbsolute(input.path) || !isKnown) return { url: null };
  const kind = GOOGLE_PAGES[extension as keyof typeof GOOGLE_PAGES];
  try {
    const { doc_id: id, resource_key: key } = linkFile.parse(await readJson(input.path));
    const query = key ? `?resourcekey=${key}` : "";
    return { url: `https://docs.google.com/${kind}/d/${id}/edit${query}` };
  } catch {
    // The reason could quote the file.
    return { url: null };
  }
}

async function readJson(file: string): Promise<unknown> {
  const handle = await open(file);
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(MAX_BYTES), 0, MAX_BYTES, 0);
    return JSON.parse(buffer.toString("utf8", 0, bytesRead));
  } finally {
    await handle.close();
  }
}
