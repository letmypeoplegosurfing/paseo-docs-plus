import {
  openExternalUrl,
  type PluginFilePanelProps,
  useRpc,
  useTranslation,
} from "@getpaseo/plugin/client";
import { Icon, Loading } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import { googleLinkRpc } from "../shared/google";
import { messages } from "./messages";

/** A file that only links to a document of Google. Its page needs a browser with a sign-in. */
export function GooglePanel({ file, theme, navigation, workspaceId }: PluginFilePanelProps) {
  const { t } = useTranslation(messages);
  const { colors } = theme;
  const queryClient = useQueryClient();
  const readLink = useRpc(googleLinkRpc);
  const { data, error } = useQuery({
    queryKey: ["docs-plus-google", file.path],
    queryFn: () => readLink({ path: file.path }),
    retry: false,
    staleTime: 0,
  });
  useEffect(
    () =>
      file.watch(
        () => void queryClient.invalidateQueries({ queryKey: ["docs-plus-google", file.path] }),
      ),
    [file, queryClient],
  );
  if (!data && !error) return <Loading />;

  const url = data?.url;
  const openInPaseo = navigation?.openBrowser;
  const openOutside = () => void (url && openExternalUrl(url).catch(() => {}));
  const button = (label: string, icon: string, onPress: () => void, isMain: boolean) => (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{
        minHeight: 44,
        paddingHorizontal: 16,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: isMain ? colors.accent : colors.border,
        backgroundColor: isMain ? colors.accent : colors.surface1,
      }}
    >
      <Icon name={icon} size={16} color={isMain ? colors.accentForeground : colors.foreground} />
      <Text style={{ color: isMain ? colors.accentForeground : colors.foreground }}>{label}</Text>
    </Pressable>
  );
  return (
    <View
      style={{
        flex: 1,
        padding: 24,
        gap: 16,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.surface0,
      }}
    >
      <Text style={{ fontSize: 16, textAlign: "center", color: colors.foreground }}>
        {file.name.replace(/\.\w+$/, "")}
      </Text>
      <Text style={{ maxWidth: 440, textAlign: "center", color: colors.foregroundMuted }}>
        {t(url ? "googleLink" : "googleUnreadable")}
      </Text>
      {url && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
          {openInPaseo &&
            button(t("openInPaseo"), "Globe", () => openInPaseo({ url, workspaceId }), true)}
          {button(t("openInBrowser"), "ExternalLink", openOutside, !openInPaseo)}
        </View>
      )}
    </View>
  );
}
