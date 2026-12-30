import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** The colors of Markdown and plain text: those of Paseo, or always light or dark. */
export const TEXT_THEMES = ["paseo", "light", "dark"] as const;
export type TextTheme = (typeof TEXT_THEMES)[number];

/** How all documents are shown on this host. */
export const viewOptions = defineSettings({
  id: "view-options",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Color the text that the last change added or rewrote. */
    highlightChanges: z.boolean().default(true),
    /** Go to the first change of every save. */
    followChanges: z.boolean().default(false),
    /** For Markdown and plain text. */
    smallText: z.boolean().default(false),
    fullWidth: z.boolean().default(false),
    /** Show single line breaks within a paragraph of Markdown, which the standard reads as spaces. */
    lineBreaks: z.boolean().default(true),
    textTheme: z.enum(TEXT_THEMES).default("paseo"),
    /** Load images from the internet without asking for each. */
    webImages: z.boolean().default(true),
  }),
});
