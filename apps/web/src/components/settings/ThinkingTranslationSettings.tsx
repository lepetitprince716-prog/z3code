import { type ThinkingTranslationMode, thinkingTranslationGenerator } from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { msg, useGT, useMessages, type Msg } from "gt-react";

import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsRow, SettingResetButton } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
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
          ? gt`The selected targets use different translation modes.`
          : messages(MODE_DESCRIPTIONS[settings.thinkingTranslation])
      }
      status={
        needsEndpoint && !mixed
          ? gt`Translation uses the text generation model, which has to be a text generator from Providers.`
          : undefined
      }
      resetAction={
        settings.thinkingTranslation !== DEFAULT_UNIFIED_SETTINGS.thinkingTranslation ? (
          <SettingResetButton
            ariaLabel={gt`Reset thinking translation to default`}
            onClick={() =>
              updateSettings({ thinkingTranslation: DEFAULT_UNIFIED_SETTINGS.thinkingTranslation })
            }
          />
        ) : null
      }
      control={
        <Select
          value={mixed ? null : settings.thinkingTranslation}
          onValueChange={(value) => {
            const mode = MODES.find((candidate) => candidate === value);
            if (mode) updateSettings({ thinkingTranslation: mode });
          }}
        >
          <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={gt`Thinking translation`}>
            <SelectValue>
              {(value: ThinkingTranslationMode | null) =>
                value === null ? gt`Mixed` : messages(MODE_LABELS[value])
              }
            </SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {MODES.map((mode) => (
              <SelectItem key={mode} hideIndicator value={mode}>
                {messages(MODE_LABELS[mode])}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
