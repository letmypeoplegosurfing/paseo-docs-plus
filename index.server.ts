import type { PluginServerContext } from "@getpaseo/plugin/server";
import { loadEngine } from "./server/engines";
import { readGoogleLink } from "./server/google";
import { closeAll, countMatches, openDocument, pageLines, renderPage } from "./server/hwp";
import { closeReaders, recognizePage } from "./server/recognition";
import { addImage, findFile, readImage, restoreDocument, watchImages } from "./server/text";
import { loadEngineRpc } from "./shared/engines";
import { googleLinkRpc } from "./shared/google";
import { recognizePageRpc } from "./shared/recognition";
import { addImageRpc, findFileRpc, readImageRpc, restoreRpc, watchImagesRpc } from "./shared/text";
import { viewOptions } from "./shared/view-options";
import { countMatchesRpc, openDocumentRpc, pageLinesRpc, renderPageRpc } from "./shared/hwp";

type Paseo = Parameters<Parameters<PluginServerContext["handle"]>[1]>[1]["paseo"];

/** Looked up here, so a client cannot name any other folder. */
async function rootOf(paseo: Paseo, workspaceId: string): Promise<string> {
  const workspace = await paseo.workspaces.ref(workspaceId).refresh();
  if (!workspace) throw new Error("Workspace not found");
  return workspace.workspaceDirectory;
}

// A thrown error would reach the panel with request details around its message.
const asFailure = (error: Error) => ({ failure: error.message });

export default function contribute(server: PluginServerContext) {
  server.registerSettings(viewOptions);
  server.handle(openDocumentRpc, ({ path }) =>
    openDocument(path).catch((error: Error) => ({ failure: error.message })),
  );
  server.handle(renderPageRpc, renderPage);
  server.handle(countMatchesRpc, countMatches);
  server.handle(pageLinesRpc, pageLines);
  server.handle(loadEngineRpc, loadEngine);
  server.handle(googleLinkRpc, readGoogleLink);
  server.handle(readImageRpc, ({ workspaceId, ...input }, { paseo }) =>
    rootOf(paseo, workspaceId)
      .then((root) => readImage(root, input))
      .catch(asFailure),
  );
  server.handle(watchImagesRpc, async ({ workspaceId, ...input }, { paseo, push }) =>
    watchImages(await rootOf(paseo, workspaceId), input, (source) => void push({ source })),
  );
  server.handle(addImageRpc, (input) => addImage(input).catch(asFailure));
  server.handle(restoreRpc, (input) => restoreDocument(input).catch(asFailure));
  server.handle(findFileRpc, async ({ workspaceId, ...input }, { paseo }) =>
    findFile(await rootOf(paseo, workspaceId), input).catch(() => ({ path: null })),
  );
  server.handle(recognizePageRpc, recognizePage);
  return () => {
    closeAll();
    closeReaders();
  };
}
