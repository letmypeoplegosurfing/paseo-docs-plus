import { type PluginFilePanelProps, useFileBytes } from "@getpaseo/plugin/client";
import { useMemo } from "react";
import type { EngineName } from "../shared/engines";
import { prepareWith } from "./engine-frame";
import { EnginePanel } from "./engine-panel";
import {
  DRAWINGS_SCRIPT,
  IS_SLIDES,
  PAGE_SCRIPT,
  PAGE_STYLE,
  SLIDES_SCRIPT,
  WORD_SCRIPT,
} from "./page-frame";
import { SHEET_SCRIPT, SHEET_STYLE } from "./sheet-frame";

interface Format {
  engines: EngineName[];
  /** A file of the engines that turns the document into one that the engine reads. */
  converter?: string;
  style: string;
  script: string;
}

const isOpenDocument = (extension: string) => /^o[dt][tp]$/.test(extension);

/** Shows files that the libraries of `engines` read inside the frame. */
function filePanel({ engines, converter, style, script }: Format) {
  return function EngineFilePanel(panel: PluginFilePanelProps) {
    const { file } = panel;
    const content = useFileBytes(file);
    const extension = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
    const wholeScript = useMemo(
      () => script + prepareWith(converter ?? (isOpenDocument(extension) ? "odf.js" : undefined), extension),
      [extension],
    );
    return (
      <EnginePanel
        panel={panel}
        engines={engines}
        bytes={content.status === "ready" ? content.bytes : null}
        failure={content.status === "error" ? content.error.message : undefined}
        style={style}
        script={wholeScript}
      />
    );
  };
}

const slides = { style: PAGE_STYLE, script: PAGE_SCRIPT + SLIDES_SCRIPT };
const word = { style: PAGE_STYLE, script: PAGE_SCRIPT + WORD_SCRIPT };
const drawings = { style: PAGE_STYLE, script: PAGE_SCRIPT + DRAWINGS_SCRIPT };
const sheet = { style: SHEET_STYLE, script: SHEET_SCRIPT };

export const SlidesPanel = filePanel({ ...slides, engines: ["slides"] });
export const WordPanel = filePanel({ ...word, engines: ["word"] });
export const DocPanel = filePanel({
  ...word,
  engines: ["word", "office97"],
  converter: "office97.js",
});
export const PptPanel = filePanel({
  ...drawings,
  script: drawings.script + IS_SLIDES,
  engines: ["ppt"],
  converter: "ppt.js",
});
export const IworkPanel = filePanel({ ...drawings, engines: ["iwork"], converter: "iwork.js" });
export const RtfPanel = filePanel({ ...word, engines: ["word"], converter: "rtf.js" });
export const SheetPanel = filePanel({ ...sheet, engines: ["sheets"], converter: "table.js" });
export const XlsPanel = filePanel({
  ...sheet,
  // Many websites and programs store a web page or plain text as .xls.
  engines: ["sheets", "office97", "spreadsheet"],
  converter: "office97.js",
});
export const SpreadsheetPanel = filePanel({
  ...sheet,
  engines: ["sheets", "spreadsheet"],
  converter: "spreadsheet.js",
});
