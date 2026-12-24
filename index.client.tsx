import type { PluginClientContext, PluginFilePanelProps } from "@getpaseo/plugin/client";
import { DocxPanel } from "./client/docx-panel";
import { Guide, guideMessages } from "./client/guide";
import { HwpPanel } from "./client/hwp-panel";

const HWP = ["hwp", "hwpx"];
const WORD = ["docx", "docm", "dotx", "dotm"];

function DocumentPanel(props: PluginFilePanelProps) {
  const isHwp = HWP.some((extension) => props.file.name.toLowerCase().endsWith(`.${extension}`));
  return isHwp ? <HwpPanel {...props} /> : <DocxPanel {...props} />;
}

export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({
    id: "guide",
    title: guideMessages.message("guide"),
    icon: "BookOpen",
    Component: Guide,
  });
  return client.addFilePanel({
    id: "document",
    title: "Docs+",
    icon: "FileText",
    files: { extensions: [...HWP, ...WORD] },
    Component: DocumentPanel,
  });
}
