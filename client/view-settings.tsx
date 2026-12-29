import { useSettings, useTranslation, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Loading, SettingsCard, SettingsRow, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { TEXT_THEMES, viewOptions } from "../shared/view-options";
import { editorMessages } from "./editor-messages";

/** The theme of Markdown and plain text, which the menu above the document changes as well. */
export function ViewSettings(_: PluginSurfaceProps) {
  const { t } = useTranslation(editorMessages);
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
  return (
    <SettingsSection title={t("textFiles")}>
      <SettingsCard>
        <SettingsSelect
          label={t("textTheme")}
          hint={t("textThemeHint")}
          error={saveError}
          value={values.textTheme}
          options={TEXT_THEMES.map((value) => ({ value, label: t(`textTheme_${value}`) }))}
          disabled={saving}
          onValueChange={(textTheme) => void settings.save({ ...values, textTheme }, revision)}
        />
      </SettingsCard>
    </SettingsSection>
  );
}
