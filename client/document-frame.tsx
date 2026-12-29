import {
  openExternalUrl,
  type PluginFilePanelProps,
  useSettings,
  useTranslation,
} from "@getpaseo/plugin/client";
import { HtmlFrame, type HtmlFrameHandle, Loading } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { z } from "zod";
import { viewOptions } from "../shared/view-options";
import { useAppKeys } from "./app-keys";
import { messages } from "./messages";
import { NoteList, useNotes } from "./notes";
import { noteSchema } from "./note-message";
import { FRAME_LABELS, type FrameLabels, viewerHtml } from "./viewer-frame";

const commonMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("shown") }),
  z.object({ type: z.literal("highlight"), value: z.boolean() }),
  z.object({ type: z.literal("follow"), value: z.boolean() }),
  z.object({ type: z.literal("link"), url: z.string() }),
  z.object({ type: z.literal("note"), note: noteSchema }),
  z.object({ type: z.literal("missing"), ids: z.array(z.number()) }),
]);

export type PostToFrame = (message: unknown) => void;

/** What every document looks like around its pages: toolbar, loading and failure. */
export function DocumentFrame<Content>({
  panel,
  content,
  failure,
  note,
  footer,
  style,
  script,
  send,
  onMessage,
}: {
  panel: PluginFilePanelProps;
  /** `send` runs each time this changes. */
  content: Content | null;
  failure?: string;
  /** Tells how the picture differs from the original program. */
  note?: string;
  /** Appears below the document. */
  footer?: ReactNode;
  style: string;
  /** See `viewerHtml`. */
  script: string;
  send(content: Content, post: PostToFrame): void;
  onMessage(message: unknown, post: PostToFrame): void;
}) {
  const { theme, navigation, workspaceId, file } = panel;
  const { t } = useTranslation(messages);
  const frame = useRef<HtmlFrameHandle>(null);
  const appKeys = useAppKeys(panel);
  const isReady = useRef(false);
  const [isShown, setIsShown] = useState(false);
  // A program that is still writing leaves an unreadable file for a moment.
  const [isStale, setIsStale] = useState(false);
  useEffect(() => {
    setIsStale(false);
    if (failure === undefined) return;
    const timer = setTimeout(() => setIsStale(true), 1500);
    return () => clearTimeout(timer);
  }, [failure]);
  const post: PostToFrame = (message) => frame.current?.postMessage(message as never);

  const sendContent = () => {
    if (content !== null && isReady.current) send(content, post);
  };
  useEffect(sendContent, [content]);

  const options = useSettings(viewOptions);
  const highlight = options.status === "ready" ? options.values.highlightChanges : undefined;
  const follow = options.status === "ready" ? options.values.followChanges : undefined;
  const sendOptions = () => {
    if (highlight === undefined || !isReady.current) return;
    post({ type: "highlight", value: highlight });
    post({ type: "follow", value: follow });
  };
  useEffect(sendOptions, [highlight, follow]);

  const [notes, changeNotes] = useNotes(file.path);
  const sendNotes = () => {
    if (isReady.current) post({ type: "notes", notes });
  };
  useEffect(sendNotes, [notes.length]);

  const html = useMemo(
    () =>
      viewerHtml({
        theme,
        labels: Object.fromEntries(
          // The frame puts in the numbers itself.
          FRAME_LABELS.map((name) => [name, t(name, { page: "{{page}}", row: "{{row}}", first: "{{first}}", last: "{{last}}" })]),
        ) as FrameLabels,
        style,
        script,
      }),
    [theme, t, style, script],
  );

  const cover = [StyleSheet.absoluteFill, { backgroundColor: theme.colors.surface0 }];
  return (
    <View ref={appKeys.ref} style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      <HtmlFrame
        ref={frame}
        fill
        html={html}
        testID="document-frame"
        onMessage={(value) => {
          if (appKeys.receive(value)) return;
          const message = commonMessage.safeParse(value).data;
          if (message?.type === "ready") {
            isReady.current = true;
            sendOptions();
            sendNotes();
            sendContent();
          } else if (message?.type === "shown") {
            setIsShown(true);
          } else if (message?.type === "highlight" || message?.type === "follow") {
            if (options.status === "ready") {
              const { values, revision } = options;
              const name = message.type === "highlight" ? "highlightChanges" : "followChanges";
              void options.save({ ...values, [name]: message.value }, revision);
            }
          } else if (message?.type === "note") {
            changeNotes((last) => [...last, { ...message.note, id: (last.at(-1)?.id ?? 0) + 1 }]);
          } else if (message?.type === "missing") {
            changeNotes((last) =>
              last.map((note) => ({ ...note, isMissing: message.ids.includes(note.id) })),
            );
          } else if (message?.type === "link") {
            const { url } = message;
            // Only the desktop app has a browser of its own.
            if (navigation?.openBrowser) navigation.openBrowser({ url, workspaceId });
            else if (/^https?:/i.test(url)) void openExternalUrl(url).catch(() => {});
          } else {
            onMessage(value, post);
          }
        }}
      />
      {isShown && note && (
        <Text style={{ padding: 8, fontSize: 12, color: theme.colors.foregroundMuted }}>{note}</Text>
      )}
      {isShown && footer}
      <NoteList panel={panel} notes={notes} onChange={changeNotes} />
      {isShown ? (
        isStale && (
          <Text style={{ padding: 8, fontSize: 12, color: theme.colors.statusWarning }}>
            {t("stale", { reason: failure ?? "" })}
          </Text>
        )
      ) : failure !== undefined ? (
        <View style={[cover, { padding: 24 }]}>
          <Text style={{ color: theme.colors.statusDanger }}>
            {t("failed", { reason: failure })}
          </Text>
        </View>
      ) : (
        <View style={cover}>
          <Loading />
        </View>
      )}
    </View>
  );
}
