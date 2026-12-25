import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Parts of the address of each kind of document, by file extension. */
export const GOOGLE_PAGES = {
  gdoc: "document",
  gsheet: "spreadsheets",
  gslides: "presentation",
} as const;

/**
 * Google Drive for desktop stores Google's own documents as small files that only have a link.
 * The file also names the account, so the host reads it and passes on nothing but the address.
 */
export const googleLinkRpc = defineRpc({
  name: "google.link",
  input: z.object({ path: z.string() }),
  output: z.object({ url: z.string().nullable() }),
});
