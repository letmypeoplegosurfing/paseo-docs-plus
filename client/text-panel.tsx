import {
  openExternalUrl,
  type PluginFilePanelProps,
  useRpc,
  useSettings,
  useSubscription,
  useTabState,
  useTranslation,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { HtmlFrame, type HtmlFrameHandle, Loading } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState, StyleSheet, Text, View } from "react-native";
import { z } from "zod";
import { loadEngineRpc } from "../shared/engines";
import {
  addImageRpc,
  findFileRpc,
  MARKDOWN_EXTENSIONS,
  readImageRpc,
  restoreRpc,
  watchImagesRpc,
} from "../shared/text";
import { TEXT_THEMES, viewOptions } from "../shared/view-options";
import { useAppKeys } from "./app-keys";
import { draftsSchema, noDrafts, openDrafts, withDraft } from "./drafts";
import { editorMessages } from "./editor-messages";
import { messages } from "./messages";
import { noteSchema } from "./note-message";
import { NoteList, useNotes } from "./notes";
import { editorColors, textFrameHtml, themeMessage } from "./text-frame";
import { type Draft, postParts, reasonOf, TextSession } from "./text-session";

/** Paseo does not write larger files. */
const MAX_EDITABLE = 1024 * 1024;

/** What the frame says apart from the text, see `frame/host.ts` and `frame/main.ts`. */
const frameMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("shown") }),
  z.object({ type: z.literal("unreadable") }),
  z.object({ type: z.literal("open"), address: z.string() }),
  z.object({ type: z.literal("recent"), ids: z.array(z.string()) }),
  z.object({
    type: z.literal("option"),
    name: z.enum(["highlightChanges", "followChanges", "smallText", "fullWidth", "lineBreaks", "webImages"]),
    value: z.boolean(),
  }),
  z.object({ type: z.literal("textTheme"), value: z.enum(TEXT_THEMES) }),
  z.object({ type: z.literal("images"), sources: z.array(z.string()) }),
  z.object({ type: z.literal("note"), note: noteSchema }),
  z.object({ type: z.literal("missing"), ids: z.array(z.number()) }),
  z.object({ type: z.literal("bytes"), id: z.number(), index: z.number(), data: z.string() }),
]);
const askMessage = z.discriminatedUnion("what", [
  z.object({ what: z.literal("image"), id: z.number(), source: z.string(), isAllowed: z.boolean() }),
  z.object({ what: z.literal("addImage"), id: z.number(), name: z.string() }),
  z.object({ what: z.literal("library"), id: z.number(), name: z.enum(["math", "diagrams"]) }),
]);

/** What the menu of blocks shows first, in all documents until the app restarts. */
let recent: string[] = [];

/** Markdown and plain text, edited in place. */
export function TextPanel(props: PluginFilePanelProps) {
  const { t } = useTranslation(messages);
  const { colors } = props.theme;
  const loadEngine = useRpc(loadEngineRpc);
  const engine = useQuery({
    queryKey: ["docs-plus-engines", "editor"],
    queryFn: () => loadEngine({ name: "editor" }),
    staleTime: Infinity,
  });
  const options = useSettings(viewOptions);
  if (engine.data && options.status === "ready") {
    // The frame belongs to one file, but a tab can go on to another one.
    return <TextDocument key={props.file.path} {...props} engine={engine.data.files["engine.js"]} />;
  }
  return (
    <View style={{ flex: 1, padding: 24, backgroundColor: colors.surface0 }}>
      {engine.error ? (
        <Text style={{ color: colors.statusDanger }}>{t("failed", { reason: engine.error.message })}</Text>
      ) : (
        <Loading />
      )}
    </View>
  );
}

function TextDocument({ engine, ...panel }: PluginFilePanelProps & { engine: string }) {
  const { file, tab, theme, workspaceId, navigation } = panel;
  const { t } = useTranslation(messages);
  const { t: say, locale } = useTranslation(editorMessages);
  const layout = useWorkspaceLayout(workspaceId);
  const options = useSettings(viewOptions);
  const textTheme = options.status === "ready" ? options.values.textTheme : "paseo";
  const background = { backgroundColor: editorColors(theme, textTheme).surface0 };
  const [{ drafts }, setTabState] = useTabState(tab, draftsSchema, noDrafts);
  const draft = drafts[file.path] ?? null;
  const tabKey = `${workspaceId}/${tab.id}`;
  useState(() => openDrafts(tabKey, drafts));
  const readImage = useRpc(readImageRpc);
  const addImage = useRpc(addImageRpc);
  const restore = useRpc(restoreRpc);
  const findFile = useRpc(findFileRpc);
  const loadEngine = useRpc(loadEngineRpc);

  const frame = useRef<HtmlFrameHandle>(null);
  const appKeys = useAppKeys({ tab, workspaceId });
  const session = useRef<TextSession | null>(null);
  const uploads = useRef(new Map<number, string[]>());
  const [isReady, setIsReady] = useState(false);
  const [isShown, setIsShown] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const post = (message: Record<string, unknown>) => frame.current?.postMessage(message);
  // A new page would lose the text, so it stays the same while everything around it changes.
  const html = useMemo(() => textFrameHtml(engine), [engine]);
  const isMarkdown = MARKDOWN_EXTENSIONS.includes(file.extension);
  const place = { workspaceId, document: file.path };
  const [sources, setSources] = useState<string[]>([]);
  useSubscription(watchImagesRpc, { ...place, sources }, ({ source }) => post({ type: "image", source }));

  // The session lives as long as the page. It calls what the last drawing of the panel gave it.
  const latest = useRef({ setTabState, setModified: tab.setModified, restore });
  latest.current = { setTabState, setModified: tab.setModified, restore };

  // Before the page is there, so that Paseo asks before it closes the tab.
  useEffect(() => {
    if (draft) tab.setModified(true);
  }, []);

  useEffect(() => {
    if (!isReady) return;
    const isEditable = file.size <= MAX_EDITABLE;
    post(themeMessage(theme, textTheme));
    post({
      type: "start",
      isMarkdown,
      isEditable,
      note: isEditable ? undefined : say("tooLarge"),
      labels: { ...labelsOf(say), ...Object.fromEntries(SHARED_LABELS.map((name) => [name, t(name)])) },
      locale,
      options: options.status === "ready" ? options.values : undefined,
      recent,
      draft: isEditable ? draft : null,
    });
    const current = new TextSession(
      {
        file,
        post,
        setModified: (isModified) => latest.current.setModified(isModified),
        keepDraft: (next: Draft | null) =>
          latest.current.setTabState({ drafts: withDraft(tabKey, file.path, next) }),
        restore: async (data) => {
          const result = await latest.current.restore({ ...place, data });
          if ("failure" in result) throw new Error(result.failure);
        },
        onUnreadable: setFailure,
      },
      isEditable ? draft : null,
    );
    session.current = current;
    // Phones stop an app soon after it is out of sight.
    const states = AppState.addEventListener("change", (state) => {
      if (state !== "active") post({ type: "flush" });
    });
    return () => {
      states.remove();
      current.close();
      session.current = null;
    };
  }, [isReady, file]);

  useEffect(() => {
    if (isReady) post(themeMessage(theme, textTheme));
  }, [isReady, theme, textTheme]);
  const values = options.status === "ready" ? options.values : undefined;
  useEffect(() => {
    if (isReady && values) post({ type: "options", options: values });
  }, [isReady, values]);

  const [notes, changeNotes] = useNotes(file.path);
  useEffect(() => {
    if (isReady) post({ type: "notes", notes });
  }, [isReady, notes.length]);

  const open = async (address: string) => {
    if (/^(?:https?:)?\/\//i.test(address)) {
      const url = address.startsWith("//") ? `https:${address}` : address;
      // Only the desktop app has a browser of its own.
      if (navigation?.openBrowser) navigation.openBrowser({ url, workspaceId });
      else await openExternalUrl(url);
    } else if (/^(?:mailto|tel):/i.test(address)) await openExternalUrl(address);
    else if (!/^[a-z][a-z\d+.-]+:/i.test(address)) {
      const { path } = await findFile({ ...place, address });
      if (path) layout.open({ panelId: "paseo/file", params: { path } });
      else post({ type: "notice", text: say("noFile") });
    }
  };

  const answer = async (value: unknown) => {
    const question = askMessage.safeParse(value).data;
    if (!question) return;
    const { id } = question;
    const reply = (data: string, detail?: string) => postParts(post, { type: "reply", id, detail }, data);
    try {
      if (question.what === "library") {
        const { files } = await loadEngine({ name: question.name });
        reply(files["engine.js"]);
        return;
      }
      if (question.what === "addImage") {
        const data = (uploads.current.get(id) ?? []).join("");
        uploads.current.delete(id);
        const result = await addImage({ ...place, name: question.name, data });
        if ("failure" in result) throw new Error(result.failure);
        reply("", result.source);
        return;
      }
      const { source, isAllowed } = question;
      const result = await readImage({ ...place, source, isAllowed });
      if ("failure" in result) throw new Error(result.failure);
      reply(result.data, result.type);
    } catch (error) {
      post({ type: "reply", id, error: reasonOf(error) });
    }
  };

  const receive = (value: unknown) => {
    if (session.current?.receive(value) || appKeys.receive(value)) return;
    const { data: message } = frameMessage.safeParse(value);
    if (!message) return void answer(value);
    if (message.type === "ready") setIsReady(true);
    else if (message.type === "shown") {
      setIsShown(true);
      setFailure(null);
    } else if (message.type === "unreadable") setFailure(say("notText"));
    else if (message.type === "images") setSources(message.sources);
    else if (message.type === "note") {
      changeNotes((last) => [...last, { ...message.note, id: (last.at(-1)?.id ?? 0) + 1 }]);
    } else if (message.type === "missing") {
      changeNotes((last) => last.map((note) => ({ ...note, isMissing: message.ids.includes(note.id) })));
    } else if (message.type === "recent") recent = message.ids;
    else if (message.type === "open") {
      open(message.address).catch((error) => post({ type: "notice", text: reasonOf(error) }));
    } else if (message.type === "option") {
      if (options.status !== "ready") return;
      void options.save({ ...options.values, [message.name]: message.value }, options.revision);
    } else if (message.type === "textTheme") {
      if (options.status !== "ready") return;
      void options.save({ ...options.values, textTheme: message.value }, options.revision);
    } else {
      const parts = uploads.current.get(message.id) ?? [];
      parts[message.index] = message.data;
      uploads.current.set(message.id, parts);
    }
  };

  const cover = [StyleSheet.absoluteFill, background];
  return (
    <View ref={appKeys.ref} style={[{ flex: 1 }, background]}>
      <HtmlFrame ref={frame} fill html={html} testID="text-frame" onMessage={receive} />
      {isShown ? null : failure === null ? (
        <View style={cover}>
          <Loading />
        </View>
      ) : (
        <View style={[cover, { padding: 24 }]}>
          <Text style={{ color: editorColors(theme, textTheme).statusDanger }}>{t("failed", { reason: failure })}</Text>
        </View>
      )}
      <NoteList panel={panel} notes={notes} onChange={changeNotes} />
    </View>
  );
}

/** What the marks of changes and the notes say in all documents. */
const SHARED_LABELS = [
  "viewOptions",
  "highlightChanges",
  "follow",
  "zoomIn",
  "zoomOut",
  "find",
  "previous",
  "next",
  "close",
  "previousChange",
  "nextChange",
  "notCompared",
  "deletedText",
  "textBefore",
  "goThere",
  "addNote",
  "addNoteHint",
  "notePlaceholder",
  "add",
  "cancel",
] as const;

type Say = ReturnType<typeof useTranslation<(typeof editorMessages)["resources"]["en"]>>["t"];

/** All texts for the frame, which fills in the values on its own. */
function labelsOf(say: Say): Record<string, string> {
  return Object.fromEntries(
    Object.keys(editorMessages.resources.en).map((key) => [
      key,
      say(key as never, { number: "{{number}}", reason: "{{reason}}", letters: "{{letters}}", kind: "{{kind}}", line: "{{line}}", first: "{{first}}", last: "{{last}}" } as never),
    ]),
  );
}
