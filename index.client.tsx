import type { PluginClientContext, PluginFilePanelProps } from "@getpaseo/plugin/client";
import { extensions, panelFor } from "./client/formats";
import { Guide, guideMessages } from "./client/guide";
import { messages } from "./client/messages";
import { ViewSettings } from "./client/view-settings";

function DocumentPanel(props: PluginFilePanelProps) {
  const Panel = panelFor(props.file.name);
  return <Panel {...props} />;
}

export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({
    id: "view",
    title: messages.message("viewOptions"),
    icon: "SlidersHorizontal",
    Component: ViewSettings,
  });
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
    files: { extensions },
    Component: DocumentPanel,
  });
}
