import {
  type PluginFilePanelProps,
  useAgent,
  useAgents,
  useComposers,
  useTranslation,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { messages } from "./messages";
import { type Note, noteMessage } from "./note-message";

type Change = (change: (notes: Note[]) => Note[]) => void;

/** Going to the chat can close the document, so its notes stay until they are handed over. */
const kept = new Map<string, Note[]>();

export function useNotes(path: string): [Note[], Change] {
  const [, redraw] = useState(0);
  return [
    kept.get(path) ?? [],
    (change) => {
      kept.set(path, change(kept.get(path) ?? []));
      redraw((count) => count + 1);
    },
  ];
}

/** The notes on a document, and the button that puts them into the chat box of an agent. */
export function NoteList({ panel, notes, onChange }: {
  panel: PluginFilePanelProps;
  notes: Note[];
  onChange: Change;
}) {
  const { t } = useTranslation(messages);
  const { workspaceId, file } = panel;
  const { colors } = panel.theme;
  const agents = useAgents({
    where: (agent) =>
      agent.workspaceId === workspaceId && !agent.background && !agent.parentAgentId && agent.status !== "closed",
    orderBy: ["lastActivityAt", "desc"],
  });
  const [chosen, setChosen] = useState<string>();
  const agentId = agents.find(({ id }) => id === chosen)?.id ?? agents[0]?.id;
  const [composer] = useComposers({ agentId: agentId ?? "" });
  const toast = useToast();
  if (!notes.length) return null;

  const hint = { fontSize: 12, color: colors.foregroundMuted };
  async function insert() {
    if (!composer) return;
    const message = noteMessage(file.path, notes, {
      intro: (path) => t("noteIntro", { path }),
      under: (heading) => t("noteUnder", { heading }),
      cut: t("noteCut"),
      missing: t("noteMissing"),
    });
    // The box can hold a message that someone has begun.
    composer.insertText(`${composer.prompt.trim() ? "\n\n" : ""}${message}\n`);
    onChange(() => []);
    toast.show(t("insertedNotes"));
    // Without this, the notes are in the box all the same.
    await composer.focus().catch(() => {});
  }
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.surface0 }}>
      <ScrollView style={{ maxHeight: 168, flexGrow: 0 }}>
        {notes.map(({ id, place, quote, text, isMissing }) => (
          <View key={id} style={{ flexDirection: "row", alignItems: "flex-start", paddingLeft: 12, paddingTop: 8 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={hint}>
                {quote ? `${place} · ${quote.replace(/\s+/g, " ")}` : place}
              </Text>
              {isMissing && (
                <Text style={{ fontSize: 12, color: colors.statusWarning }}>{t("noteMissing")}</Text>
              )}
              <Text style={{ fontSize: 13, color: colors.foreground }}>{text}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("removeNote")}
              hitSlop={8}
              onPress={() => onChange((last) => last.filter((note) => note.id !== id))}
              style={{ paddingHorizontal: 12, paddingVertical: 4 }}
            >
              <Icon name="X" size={16} color={colors.foregroundMuted} />
            </Pressable>
          </View>
        ))}
      </ScrollView>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 8, padding: 8 }}>
        {agents.length > 1 && (
          <ScrollView
            horizontal
            accessibilityRole="radiogroup"
            accessibilityLabel={t("insertInto")}
            style={{ flexGrow: 0, flexShrink: 1 }}
          >
            {agents.map(({ id }) => (
              <AgentChoice key={id} id={id} colors={colors} isChosen={id === agentId} onPress={() => setChosen(id)} />
            ))}
          </ScrollView>
        )}
        {composer ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void insert()}
            style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 14, borderRadius: 8, backgroundColor: colors.accent }}
          >
            <Text style={{ fontSize: 13, color: colors.accentForeground }}>{t("insertNotes")}</Text>
          </Pressable>
        ) : (
          <Text style={[hint, { flex: 1, padding: 4 }]}>{t("noAgent")}</Text>
        )}
      </View>
    </View>
  );
}

function AgentChoice({ id, colors, isChosen, onPress }: {
  id: string;
  colors: PluginFilePanelProps["theme"]["colors"];
  isChosen: boolean;
  onPress(): void;
}) {
  const { t } = useTranslation(messages);
  const title = useAgent(id, (agent) => agent.title);
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: isChosen }}
      onPress={onPress}
      style={{
        maxWidth: 200,
        minHeight: 36,
        justifyContent: "center",
        marginRight: 6,
        paddingHorizontal: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: isChosen ? colors.accent : colors.border,
      }}
    >
      <Text numberOfLines={1} style={{ fontSize: 13, color: isChosen ? colors.foreground : colors.foregroundMuted }}>
        {title || t("unnamedAgent")}
      </Text>
    </Pressable>
  );
}
