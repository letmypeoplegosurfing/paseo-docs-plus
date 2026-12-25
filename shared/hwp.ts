import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const openDocumentRpc = defineRpc({
  name: "document.open",
  input: z.object({ path: z.string() }),
  output: z.union([
    z.object({
      /** Changes when the file does. Pages of an older version are refused. */
      version: z.string(),
      /** Page sizes in px. */
      pages: z.array(z.object({ width: z.number(), height: z.number() })),
    }),
    // A thrown error would reach the panel with request details around its message.
    z.object({ failure: z.string() }),
  ]),
});

export const renderPageRpc = defineRpc({
  name: "document.page",
  input: z.object({ path: z.string(), version: z.string(), page: z.number().int().nonnegative() }),
  output: z.object({ svg: z.string() }),
});

export const countMatchesRpc = defineRpc({
  name: "document.count",
  input: z.object({
    path: z.string(),
    version: z.string(),
    /** Lowercase and without spaces, like the text it is compared with. */
    query: z.string().min(1),
  }),
  output: z.object({ counts: z.array(z.number()) }),
});

/** The text of each page, to tell what an update changed. See `Line` in viewer/compare.ts. */
export const pageLinesRpc = defineRpc({
  name: "document.lines",
  input: z.object({ path: z.string(), version: z.string() }),
  output: z.object({
    lines: z.array(
      z.array(
        z.object({
          text: z.string(),
          isCell: z.boolean().optional(),
        }),
      ),
    ),
  }),
});
