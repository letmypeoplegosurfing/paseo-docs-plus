import type { PluginFilePanelProps } from "@getpaseo/plugin/client";
import type { ComponentType } from "react";
import { DocxPanel } from "./docx-panel";
import { GooglePanel } from "./google-panel";
import { HwpPanel } from "./hwp-panel";
import {
  DocPanel,
  IworkPanel,
  PptPanel,
  RtfPanel,
  SheetPanel,
  SlidesPanel,
  SpreadsheetPanel,
  WordPanel,
  XlsPanel,
} from "./office-panels";
import { PdfPanel } from "./pdf-panel";
import { TextPanel } from "./text-panel";
import { MARKDOWN_EXTENSIONS, TEXT_EXTENSIONS } from "../shared/text";

type Panel = ComponentType<PluginFilePanelProps>;

const FORMATS: [extensions: string[], Panel][] = [
  [["hwp", "hwpx"], HwpPanel],
  [["docx", "docm", "dotx", "dotm"], DocxPanel],
  [["odt", "ott"], WordPanel],
  [["doc", "dot"], DocPanel],
  [["rtf"], RtfPanel],
  [["pdf"], PdfPanel],
  [["pptx", "pptm", "ppsx", "ppsm", "potx", "potm", "odp", "otp"], SlidesPanel],
  [["ppt", "pps", "pot"], PptPanel],
  [["key", "pages"], IworkPanel],
  [["xlsx", "xlsm", "xltx", "xltm", "ods", "ots", "csv", "tsv", "tab"], SheetPanel],
  [["xls", "xlt"], XlsPanel],
  [["xlsb", "numbers"], SpreadsheetPanel],
  [["gdoc", "gsheet", "gslides"], GooglePanel],
  [[...MARKDOWN_EXTENSIONS, ...TEXT_EXTENSIONS], TextPanel],
];

const panels = new Map(
  FORMATS.flatMap(([extensions, panel]) => extensions.map((extension) => [extension, panel])),
);

export const extensions = [...panels.keys()];

export function panelFor(fileName: string): Panel {
  return panels.get(fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase()) ?? DocxPanel;
}
