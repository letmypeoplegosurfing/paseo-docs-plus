import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const MARKDOWN_EXTENSIONS = ["md", "markdown", "mdown", "mkd"];
export const TEXT_EXTENSIONS = ["txt", "text"];

const documentPlace = {
  workspaceId: z.string(),
  /** The absolute path of the open document. */
  document: z.string(),
};
const failure = z.object({ failure: z.string() });

/** An image that a document mentions, by its address in the text. */
export const readImageRpc = defineRpc({
  name: "text.image",
  input: z.object({
    ...documentPlace,
    source: z.string(),
    /** The user asked for this image from the internet. */
    isAllowed: z.boolean(),
  }),
  output: z.union([z.object({ type: z.string(), data: z.string() }), failure]),
});

/** Tells which of the images in the workspace changed. */
export const watchImagesRpc = defineSubscription({
  name: "text.watch-images",
  input: z.object({ ...documentPlace, sources: z.array(z.string()).max(500) }),
  event: z.object({ source: z.string() }),
});

/** Stores an image in the folder of the document and returns its address for the text. */
export const addImageRpc = defineRpc({
  name: "text.add-image",
  input: z.object({ ...documentPlace, name: z.string(), data: z.string() }),
  output: z.union([z.object({ source: z.string() }), failure]),
});

/** Creates a document again that was deleted while it was open. */
export const restoreRpc = defineRpc({
  name: "text.restore",
  input: z.object({ ...documentPlace, data: z.string() }),
  output: z.union([z.object({ isDone: z.literal(true) }), failure]),
});

/** What a link to a file in the text leads to. */
export const findFileRpc = defineRpc({
  name: "text.find",
  input: z.object({ ...documentPlace, address: z.string() }),
  output: z.object({ path: z.string().nullable() }),
});
