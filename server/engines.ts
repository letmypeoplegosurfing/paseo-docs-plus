import type { EngineName } from "../shared/engines";

type Files = Record<string, string>;

// Dynamic, so that starting the plugin does not read megabytes that nobody asked for.
const engines: Record<EngineName, () => Promise<{ default: Files }>> = {
  word: () => import("./vendor/engines/word.json"),
  slides: () => import("./vendor/engines/slides.json"),
  sheets: () => import("./vendor/engines/sheets.json"),
  office97: () => import("./vendor/engines/office97.json"),
  pdf: () => import("./vendor/engines/pdf.json"),
  ppt: () => import("./vendor/engines/ppt.json"),
  iwork: () => import("./vendor/engines/iwork.json"),
  spreadsheet: () => import("./vendor/engines/spreadsheet.json"),
  editor: () => import("./vendor/engines/editor.json"),
  math: () => import("./vendor/engines/math.json"),
  diagrams: () => import("./vendor/engines/diagrams.json"),
};

export async function loadEngine({ name }: { name: EngineName }): Promise<{ files: Files }> {
  return { files: (await engines[name]()).default };
}
