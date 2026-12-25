import {
  type PluginFilePanelProps,
  useFileBytes,
  useRpc,
  useTranslation,
} from "@getpaseo/plugin/client";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { z } from "zod";
import { recognizePageRpc } from "../shared/recognition";
import type { PostToFrame } from "./document-frame";
import { prepareWith } from "./engine-frame";
import { EnginePanel } from "./engine-panel";
import { messages } from "./messages";
import { PAGE_SCRIPT, PAGE_STYLE, PDF_SCRIPT } from "./page-frame";

/** See recognition-frame.ts. */
const readingMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("recognize"), request: z.number(), page: z.number() }),
  z.object({
    type: z.literal("reading"),
    /** Pages without usable text. */
    total: z.number(),
    done: z.number(),
    isReading: z.boolean(),
    failure: z.string().optional(),
  }),
]);
type Reading = Extract<z.infer<typeof readingMessage>, { type: "reading" }>;

const script = PAGE_SCRIPT + PDF_SCRIPT + prepareWith();

/** Shows PDF files. The host reads pages that are only pictures, such as scans. */
export function PdfPanel(panel: PluginFilePanelProps) {
  const { file } = panel;
  const content = useFileBytes(file);
  const bytes = content.status === "ready" ? content.bytes : null;
  const recognizePage = useRpc(recognizePageRpc);
  const [reading, setReading] = useState<Reading>();
  const frame = useRef<PostToFrame>(undefined);

  async function recognize({ request, page }: { request: number; page: number }, post: PostToFrame) {
    const answer = await recognizePage({
      path: file.path,
      size: bytes?.length ?? 0,
      page,
    }).catch((error: Error) => ({ failure: error.message }));
    post({ type: "recognized", request, ...answer });
  }

  return (
    <EnginePanel
      panel={panel}
      engines={["pdf"]}
      bytes={bytes}
      failure={content.status === "error" ? content.error.message : undefined}
      style={PAGE_STYLE}
      script={script}
      onMessage={(value, post) => {
        const message = readingMessage.safeParse(value).data;
        frame.current = post;
        if (message?.type === "recognize") void recognize(message, post);
        else if (message) setReading(message);
      }}
      footer={
        reading && (
          <ReadingState
            reading={reading}
            theme={panel.theme}
            onSwitch={(value) => frame.current?.({ type: "reading", value })}
          />
        )
      }
    />
  );
}

function ReadingState({
  reading: { total, done, isReading, failure },
  theme: { colors },
  onSwitch,
}: {
  reading: Reading;
  theme: PluginFilePanelProps["theme"];
  onSwitch(value: boolean): void;
}) {
  const { t } = useTranslation(messages);
  if (!total) return null;
  const isDone = done === total;
  const text = failure
    ? t("recognitionFailed", { reason: failure })
    : isDone
      ? t("recognized")
      : isReading
        ? t("recognizing", { page: done + 1, total })
        : t("recognizedPart", { done, total });
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8 }}>
      <Text
        style={{
          flexShrink: 1,
          paddingVertical: 8,
          fontSize: 12,
          color: failure ? colors.statusWarning : colors.foregroundMuted,
        }}
      >
        {text}
      </Text>
      {!isDone && (
        <Pressable
          accessibilityRole="button"
          onPress={() => onSwitch(!isReading)}
          style={{ padding: 8 }}
        >
          <Text style={{ fontSize: 12, color: colors.accent }}>
            {t(isReading ? "stopReading" : "continueReading")}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
