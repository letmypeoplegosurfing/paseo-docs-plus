import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * A word and three corners of its box: top left, top right and bottom left, each as x and y. They
 * are parts of the page's width and height, so 1 is its right or bottom edge.
 */
const word = z.tuple([
  z.string(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
]);
export type RecognizedWord = z.infer<typeof word>;

/** Reads the picture of a PDF page, for pages without usable text. */
export const recognizePageRpc = defineRpc({
  name: "pdf.recognize",
  input: z.object({
    path: z.string(),
    /** The size of the version that the panel shows. Another version is refused. */
    size: z.number(),
    page: z.number().int().nonnegative(),
  }),
  output: z.union([
    /** In reading order. */
    z.object({ words: z.array(word) }),
    // A thrown error would reach the panel with request details around its message.
    z.object({ failure: z.string() }),
  ]),
});
