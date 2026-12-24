import { type PluginFilePanelProps, useSettings, useTranslation } from "@getpaseo/plugin/client";
import { HtmlFrame, type HtmlFrameHandle, Loading } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { z } from "zod";
import { viewOptions } from "../shared/view-options";
import { messages } from "./messages";
import { viewerHtml } from "./viewer-frame";

const commonMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("shown") }),
  z.object({ type: z.literal("highlight"), value: z.boolean() }),
  z.object({ type: z.literal("link"), url: z.string() }),
]);

export type PostToFrame = (message: unknown) => void;

/** What every document looks like around its pages: toolbar, loading and failure. */
export function DocumentFrame<Content>({
  panel: { theme, navigation, workspaceId },
  content,
  failure,
  style,
  script,
  send,
  onMessage,
}: {
  panel: PluginFilePanelProps;
  /** `send` runs each time this changes. */
  content: Content | null;
  failure?: string;
  style: string;
  /** See `viewerHtml`. */
  script: string;
  send(content: Content, post: PostToFrame): void;
  onMessage(message: unknown, post: PostToFrame): void;
}) {
  const { t } = useTranslation(messages);
  const frame = useRef<HtmlFrameHandle>(null);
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
  const sendOptions = () => {
    if (highlight !== undefined && isReady.current) post({ type: "highlight", value: highlight });
  };
  useEffect(sendOptions, [highlight]);

  const html = useMemo(
    () =>
      viewerHtml({
        theme,
        labels: {
          zoomIn: t("zoomIn"),
          zoomOut: t("zoomOut"),
          fitWidth: t("fitWidth"),
          page: t("page"),
          find: t("find"),
          previous: t("previous"),
          next: t("next"),
          changes: t("changes"),
          follow: t("follow"),
          highlight: t("highlight"),
        },
        style,
        script,
      }),
    [theme, t, style, script],
  );

  const cover = [StyleSheet.absoluteFill, { backgroundColor: theme.colors.surface0 }];
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      <HtmlFrame
        ref={frame}
        fill
        html={html}
        testID="document-frame"
        onMessage={(value) => {
          const message = commonMessage.safeParse(value).data;
          if (message?.type === "ready") {
            isReady.current = true;
            sendOptions();
            sendContent();
          } else if (message?.type === "shown") {
            setIsShown(true);
          } else if (message?.type === "highlight") {
            if (options.status === "ready") {
              const { values, revision } = options;
              void options.save({ ...values, highlightChanges: message.value }, revision);
            }
          } else if (message?.type === "link") {
            navigation?.openBrowser?.({ url: message.url, workspaceId });
          } else {
            onMessage(value, post);
          }
        }}
      />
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
