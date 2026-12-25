import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** The libraries that draw documents inside the viewer's frame, and the editor for text. */
export const engineNames = ["word", "slides", "sheets", "office97", "spreadsheet", "pdf", "ppt", "iwork", "editor", "math", "diagrams"] as const;
export type EngineName = (typeof engineNames)[number];

/** Only a panel that shows such a document asks for them, which keeps the app's part small. */
export const loadEngineRpc = defineRpc({
  name: "engine.load",
  input: z.object({ name: z.enum(engineNames) }),
  /** Files by name, compressed with gzip and encoded as base64. `engine.js` is the code. */
  output: z.object({ files: z.record(z.string(), z.string()) }),
});
