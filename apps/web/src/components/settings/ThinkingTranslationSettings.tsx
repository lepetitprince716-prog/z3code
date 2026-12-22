import { type ThinkingTranslationMode, thinkingTranslationGenerator } from "@t3tools/contracts";
import { msg, useGT, useMessages, type Msg } from "gt-react";

import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsSelect } from "./SettingsSelect";
import { useSettingReset } from "./useSettingReset";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

const MODES = [
  "off",
  "onRequest",
  "followStreaming",
] as const satisfies ReadonlyArray<ThinkingTranslationMode>;

const MODE_LABELS: Record<ThinkingTranslationMode, string | Msg> = {
  off: msg({ context: "thinking translation mode" })`Off`,
  onRequest: msg({ context: "thinking translation mode" })`On request`,
  followStreaming: msg("On request and while streaming"),
};

const MODE_DESCRIPTIONS: Record<ThinkingTranslationMode, string> = {
  off: msg("Thinking stays in the language the model wrote it in."),
  onRequest: msg("Each thinking block offers Translate, into the language of this interface."),
  followStreaming: msg(
    "Thinking that streams while you watch translates paragraph by paragraph. Other blocks offer Translate.",
  ),
};

export function ThinkingTranslationSettings() {
  const gt = useGT();
  const messages = useMessages();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const reset = useSettingReset();
  const mixed = useScopedSettingsMixed(["thinkingTranslation"]);
  const needsEndpoint =
    settings.thinkingTranslation !== "off" && thinkingTranslationGenerator(settings) === undefined;

  return (
    <SettingsRow
      serverScoped
      settingKeys={["thinkingTranslation"]}
      {...searchableSetting("thinking-translation")}
      description={
        mixed
          ? gt`The selected workstations and projects use different modes.`
          : messages(MODE_DESCRIPTIONS[settings.thinkingTranslation])
      }
      status={
        needsEndpoint && !mixed
          ? gt`Translation uses the text generation model, which has to be a text generator from Providers.`
          : undefined
      }
      resetAction={reset("thinkingTranslation", gt`Reset thinking translation to default`)}
      control={
        <SettingsSelect
          label={gt`Thinking translation`}
          value={mixed ? null : settings.thinkingTranslation}
          options={MODES.map((value) => ({ value, label: messages(MODE_LABELS[value]) }))}
          onChange={(thinkingTranslation) => updateSettings({ thinkingTranslation })}
        />
      }
    />
  );
}
