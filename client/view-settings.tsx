import { type PluginSurfaceProps, useSettings, useTranslation } from "@getpaseo/plugin/client";
import { Loading, SettingsCard, SettingsRow, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { TEXT_THEMES, viewOptions } from "../shared/view-options";
import { editorMessages } from "./editor-messages";
import { messages } from "./messages";

/** The settings that the menu above a document has as well. */
export function ViewSettings({ theme }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const { t: say } = useTranslation(editorMessages);
  const settings = useSettings(viewOptions);
  if (settings.status === "loading") return <Loading />;
  if (settings.status !== "ready") {
    return (
      <SettingsCard>
        <SettingsRow label={settings.error} />
      </SettingsCard>
    );
  }
  const { values, revision, saving, saveError } = settings;
  const save = (change: Partial<typeof values>) => void settings.save({ ...values, ...change }, revision);
  const toggle = (name: "highlightChanges" | "followChanges" | "smallText" | "fullWidth" | "lineBreaks" | "webImages", label: string, hint?: string) => (
    <SettingsSwitch label={label} hint={hint} value={values[name]} disabled={saving} onValueChange={(value) => save({ [name]: value })} />
  );
  return (
    <>
      <SettingsSection title={say("allDocuments")} info={say("settingsHint")}>
        <SettingsCard>
          {toggle("highlightChanges", t("highlightChanges"))}
          {toggle("followChanges", t("follow"), say("followHint"))}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={say("textFiles")} info={say("settingsHint")}>
        <SettingsCard>
          <SettingsSelect
            label={say("textTheme")}
            value={values.textTheme}
            options={TEXT_THEMES.map((value) => ({ value, label: say(`textTheme_${value}`) }))}
            disabled={saving}
            onValueChange={(textTheme) => save({ textTheme })}
          />
          {toggle("smallText", say("smallText"))}
          {toggle("fullWidth", say("fullWidth"))}
          {toggle("lineBreaks", say("lineBreaks"), say("lineBreaksHint"))}
          {toggle("webImages", say("webImages"), say("webImagesHint"))}
        </SettingsCard>
      </SettingsSection>
      {saveError ? <Text style={{ color: theme.colors.statusDanger }}>{saveError}</Text> : null}
    </>
  );
}
