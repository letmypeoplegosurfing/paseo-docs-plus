import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** How all documents are shown on this host. */
export const viewOptions = defineSettings({
  id: "view-options",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Color the text that the last change added or rewrote. */
    highlightChanges: z.boolean().default(true),
    /** For Markdown and plain text. */
    smallText: z.boolean().default(false),
    fullWidth: z.boolean().default(false),
    /** Load images from the internet without asking for each. */
    webImages: z.boolean().default(true),
  }),
});
