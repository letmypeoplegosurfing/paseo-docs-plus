import type { PluginServerContext } from "@getpaseo/plugin/server";
import { closeAll, countMatches, openDocument, pageLines, renderPage } from "./server/hwp";
import { viewOptions } from "./shared/view-options";
import { countMatchesRpc, openDocumentRpc, pageLinesRpc, renderPageRpc } from "./shared/hwp";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(viewOptions);
  server.handle(openDocumentRpc, ({ path }) =>
    openDocument(path).catch((error: Error) => ({ failure: error.message })),
  );
  server.handle(renderPageRpc, renderPage);
  server.handle(countMatchesRpc, countMatches);
  server.handle(pageLinesRpc, pageLines);
  return closeAll;
}
