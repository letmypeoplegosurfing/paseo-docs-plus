import { type PluginFilePanelProps, useRpc, useTranslation } from "@getpaseo/plugin/client";
import { Loading } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { z } from "zod";
import { type EngineName, loadEngineRpc } from "../shared/engines";
import { DocumentFrame, type PostToFrame } from "./document-frame";
import { engineScript } from "./engine-frame";
import { messages } from "./messages";
import { RECEIVE_BYTES, sendBytes } from "./send-bytes";

const resultMessage = z.object({
  type: z.literal("result"),
  failure: z
    .object({
      kind: z.enum(["empty", "protected", "secret", "unreadable"]),
      /** What the library said. */
      reason: z.string(),
    })
    .nullable(),
  /** What the viewer cannot show like the original program. */
  note: z.enum(["formulas", "cut", "simplified"]).optional(),
});

/** A document that libraries from the host draw inside the frame. */
export function EnginePanel({
  panel,
  engines,
  bytes,
  failure,
  style,
  script,
  footer,
  onMessage,
}: {
  panel: PluginFilePanelProps;
  engines: EngineName[];
  bytes: Uint8Array | null;
  failure?: string;
  style: string;
  script: string;
  footer?: ReactNode;
  /** Gets what the script posts beside the result. */
  onMessage?(message: unknown, post: PostToFrame): void;
}) {
  const { t } = useTranslation(messages);
  const { colors } = panel.theme;
  const loadEngine = useRpc(loadEngineRpc);
  const library = useQuery({
    queryKey: ["docs-plus-engines", ...engines],
    queryFn: () => Promise.all(engines.map((name) => loadEngine({ name }))),
    staleTime: Infinity,
  });
  const packs = library.data;
  const wholeScript = useMemo(
    () => packs && `${RECEIVE_BYTES}${engineScript(packs.map(({ files }) => files))}${script}`,
    [packs, script],
  );
  const [result, setResult] = useState<z.infer<typeof resultMessage>>();
  const problem = result?.failure;
  if (!wholeScript) {
    return (
      <View style={{ flex: 1, padding: 24, backgroundColor: colors.surface0 }}>
        {library.error ? (
          <Text style={{ color: colors.statusDanger }}>
            {t("failed", { reason: library.error.message })}
          </Text>
        ) : (
          <Loading />
        )}
      </View>
    );
  }
  return (
    <DocumentFrame
      panel={panel}
      content={bytes}
      failure={failure ?? (problem ? t(problem.kind, { reason: problem.reason }) : undefined)}
      note={result?.note && t(result.note)}
      footer={footer}
      style={style}
      script={wholeScript}
      send={sendBytes}
      onMessage={(value, post) => {
        const message = resultMessage.safeParse(value).data;
        // The previous version stays visible after a failure, and so does its note.
        if (message) setResult((last) => ({ note: last?.note, ...message }));
        else onMessage?.(value, post);
      }}
    />
  );
}
