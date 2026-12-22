import { useState } from "react";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import {
  type ChatWidth,
  type EffortDisplay,
  type EnvironmentIdentificationMode,
  MAX_APPEARANCE_CONTRAST,
  MAX_GLASS_OPACITY,
  MAX_PANEL_ANIMATION_DURATION_MS,
  MIN_APPEARANCE_CONTRAST,
  MIN_GLASS_OPACITY,
  MIN_PANEL_ANIMATION_DURATION_MS,
} from "@t3tools/contracts/settings";
import {
  resolveSidebarStageBackdropVariant,
  type SidebarStageBackdropVariant,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { useCustomThemes } from "../../hooks/useCustomThemes";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useTheme } from "../../hooks/useTheme";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import { Switch } from "../ui/switch";
import { ThemeLibrary } from "./ThemeSettings";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsFold } from "./SettingsFold";
import { SettingsSelect } from "./SettingsSelect";
import { SettingsSlider } from "./SettingsSlider";
import { useSettingReset } from "./useSettingReset";
import { PanelAnimationsPreview } from "./PanelAnimationsPreview";
import { TypographySection } from "./TypographySettings";
import { ThreadDetailsItemsRow } from "./ThreadDetailsItemsRow";
import { SidebarRowLayoutRow } from "./SidebarRowLayoutRow";

const ENVIRONMENT_IDENTIFICATION_LABELS: Record<EnvironmentIdentificationMode, string> = {
  artwork: msg("Artwork"),
  "nightly-artwork": msg("Nightly artwork"),
  "dev-artwork": msg("Dev artwork"),
  pill: msg("Version pill"),
  none: msg("None"),
};

// The default "artwork" follows the running channel, so it is labeled as that channel's art,
// or as "None" on Latest. The other channel's art is offered as a fixed choice.
function environmentIdentificationOptions(
  stageVariant: SidebarStageBackdropVariant | null,
): ReadonlyArray<readonly [EnvironmentIdentificationMode, string]> {
  if (stageVariant === "dev") {
    return [
      ["artwork", msg("Dev artwork")],
      ["nightly-artwork", msg("Nightly artwork")],
      ["pill", msg("Version pill")],
      ["none", msg("None")],
    ];
  }
  if (stageVariant === "nightly") {
    return [
      ["artwork", msg("Nightly artwork")],
      ["dev-artwork", msg("Dev artwork")],
      ["pill", msg("Version pill")],
      ["none", msg("None")],
    ];
  }
  return [
    ["artwork", msg("None")],
    ["nightly-artwork", msg("Nightly artwork")],
    ["dev-artwork", msg("Dev artwork")],
  ];
}

const CHAT_WIDTH_LABELS: Record<ChatWidth, string | Msg> = {
  comfortable: msg("Comfortable"),
  wide: msg("Wide"),
  full: msg({ context: "chat width" })`Full`,
};

const EFFORT_DISPLAY_LABELS: Record<EffortDisplay, string | Msg> = {
  label: msg({ context: "show effort as a word" })`Word`,
  bars: msg({ context: "show effort as bars" })`Bars`,
};

const DIFF_COLOR_SCHEME_LABELS = {
  "red-green": msg("Red & green"),
  "blue-orange": msg("Blue & orange"),
} as const;

export function AppearanceSettingsPanel() {
  const searchableSetting = useSearchableSetting();
  const {
    appearanceMode,
    refreshTheme,
    resolvedTheme,
    setAppearanceMode,
    setTheme,
    setThemeHalf,
    theme,
    themeHalves,
  } = useTheme();
  const gt = useGT();
  const m = useMessages();
  const customThemes = useCustomThemes();
  const [isImportThemeOpen, setIsImportThemeOpen] = useState(false);
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const reset = useSettingReset();
  const environmentStageLabel = useEnvironmentStageLabel();
  const environmentStageVariant = resolveSidebarStageBackdropVariant(environmentStageLabel);
  const identificationOptions = environmentIdentificationOptions(environmentStageVariant);
  // A mode picked on another channel is not offered on this one, but it is still the saved value.
  const identificationMode = settings.environmentIdentificationMode;
  const identificationChoices = identificationOptions.some(
    ([value]) => value === identificationMode,
  )
    ? identificationOptions
    : [
        ...identificationOptions,
        [identificationMode, ENVIRONMENT_IDENTIFICATION_LABELS[identificationMode]] as const,
      ];
  const effectiveEnvironmentIdentificationMode = useEnvironmentIdentificationMode();
  const themeHidesEnvironmentArtwork =
    effectiveEnvironmentIdentificationMode === "pill" &&
    resolveSidebarStageBackdropVariant(environmentStageLabel, identificationMode) !== null;
  const environmentIdentificationDescription = themeHidesEnvironmentArtwork
    ? environmentStageVariant
      ? gt`Only built-in themes show artwork, so this theme shows the version pill.`
      : gt`Only built-in themes show artwork.`
    : environmentStageVariant
      ? gt`How the sidebar marks a Dev or Nightly build.`
      : gt`Artwork at the top of the sidebar.`;

  return (
    <SettingsPageContainer>
      <SettingsSection id="appearance" title={gt`Colors & themes`} bare hideTitle>
        <div id={searchableSetting("theme").id}>
          <ThemeLibrary
            appearanceMode={appearanceMode}
            customThemes={customThemes}
            initialAppearance={resolvedTheme}
            refreshTheme={refreshTheme}
            isImportOpen={isImportThemeOpen}
            setAppearanceMode={setAppearanceMode}
            setTheme={setTheme}
            setThemeHalf={setThemeHalf}
            theme={theme}
            themeHalves={themeHalves}
            onImportOpenChange={setIsImportThemeOpen}
          />
        </div>
      </SettingsSection>

      <SettingsSection id="appearance-interface" title={gt`Interface`}>
        <SettingsRow
          {...searchableSetting("chat-width")}
          description={gt`How wide messages can grow on a large screen.`}
          resetAction={reset("chatWidth", gt`Reset chat width to default`)}
          control={
            <SettingsSelect
              label={gt`Chat width`}
              value={settings.chatWidth}
              options={(["comfortable", "wide", "full"] as const).map((value) => ({
                value,
                label: m(CHAT_WIDTH_LABELS[value]),
              }))}
              onChange={(chatWidth) => updateSettings({ chatWidth })}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("setting-appearance-contrast")}
          resetAction={reset("appearanceContrast", gt`Reset contrast to default`)}
          control={
            <SettingsSlider
              id="appearance-contrast"
              label={gt`Contrast`}
              unit="%"
              value={settings.appearanceContrast}
              min={MIN_APPEARANCE_CONTRAST}
              max={MAX_APPEARANCE_CONTRAST}
              step={5}
              onChange={(appearanceContrast) => updateSettings({ appearanceContrast })}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("setting-glass-opacity")}
          description={gt`Menus, dialogs and the composer.`}
          resetAction={reset("glassOpacity", gt`Reset glass opacity to default`)}
          control={
            <SettingsSlider
              id="glass-opacity"
              label={gt`Glass opacity`}
              unit="%"
              value={settings.glassOpacity}
              min={MIN_GLASS_OPACITY}
              max={MAX_GLASS_OPACITY}
              step={5}
              onChange={(glassOpacity) => updateSettings({ glassOpacity })}
            />
          }
        />
        <SidebarRowLayoutRow />
        <ThreadDetailsItemsRow />
        <SettingsRow
          {...searchableSetting("proactive-panels")}
          description={gt`When a new subagent starts.`}
          resetAction={reset(
            "proactivePanelsEnabled",
            gt`Reset opening the subagents panel to default`,
          )}
          control={
            <Switch
              checked={settings.proactivePanelsEnabled}
              onCheckedChange={(checked) =>
                updateSettings({ proactivePanelsEnabled: Boolean(checked) })
              }
              aria-label={gt`Open subagents panel proactively`}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("math-rendering")}
          description={gt`Typesets LaTeX such as $x^2$ in messages and Markdown previews.`}
          resetAction={reset("mathRenderingEnabled", gt`Reset math rendering to default`)}
          control={
            <Switch
              checked={settings.mathRenderingEnabled}
              onCheckedChange={(checked) =>
                updateSettings({ mathRenderingEnabled: Boolean(checked) })
              }
              aria-label={gt`Render math`}
            />
          }
        />
        <SettingsFold
          targetIds={[
            searchableSetting("effort-display").id,
            searchableSetting("change-count-colors").id,
            searchableSetting("panel-animations").id,
            searchableSetting("environment-identification").id,
            // Environment identification's search result lands on this section.
            "appearance-interface",
            searchableSetting("composer-context").id,
          ]}
        >
          <SettingsRow
            {...searchableSetting("effort-display")}
            description={gt`In the composer.`}
            resetAction={reset("effortDisplay", gt`Reset effort display to default`)}
            control={
              <SettingsSelect
                label={gt`Effort display`}
                value={settings.effortDisplay}
                options={(["label", "bars"] as const).map((value) => ({
                  value,
                  label: m(EFFORT_DISPLAY_LABELS[value]),
                }))}
                onChange={(effortDisplay) => updateSettings({ effortDisplay })}
              />
            }
          />
          <SettingsRow
            {...searchableSetting("change-count-colors")}
            description={gt`For counts of added and removed lines.`}
            resetAction={reset("diffColorScheme", gt`Reset change count colors to default`)}
            control={
              <SettingsSelect
                label={gt`Change count colors`}
                value={settings.diffColorScheme}
                options={(["red-green", "blue-orange"] as const).map((value) => ({
                  value,
                  label: m(DIFF_COLOR_SCHEME_LABELS[value]),
                }))}
                onChange={(diffColorScheme) => updateSettings({ diffColorScheme })}
              />
            }
          />
          <SettingsRow
            {...searchableSetting("composer-context")}
            description={gt`Keeps the branch and worktree under the composer after a thread starts.`}
            resetAction={reset(
              "persistComposerContextStrip",
              gt`Reset composer context to default`,
            )}
            control={
              <Switch
                checked={settings.persistComposerContextStrip}
                onCheckedChange={(checked) =>
                  updateSettings({ persistComposerContextStrip: Boolean(checked) })
                }
                aria-label={gt`Keep composer context visible in active threads`}
              />
            }
          />
          <SettingsRow
            {...searchableSetting("panel-animations")}
            description={gt`How fast panels open and close.`}
            wide
            resetAction={reset("panelAnimationDurationMs", gt`Reset panel animations to default`)}
            control={
              <>
                <PanelAnimationsPreview durationMs={settings.panelAnimationDurationMs} />
                <SettingsSlider
                  id="panel-animation-duration"
                  label={gt`Panel animation duration`}
                  unit=" ms"
                  value={settings.panelAnimationDurationMs}
                  min={MIN_PANEL_ANIMATION_DURATION_MS}
                  max={MAX_PANEL_ANIMATION_DURATION_MS}
                  step={25}
                  onChange={(panelAnimationDurationMs) =>
                    updateSettings({ panelAnimationDurationMs })
                  }
                />
              </>
            }
          />
          <SettingsRow
            {...searchableSetting("environment-identification")}
            description={environmentIdentificationDescription}
            resetAction={reset(
              "environmentIdentificationMode",
              gt`Reset environment identification to default`,
            )}
            control={
              <SettingsSelect
                label={gt`Environment identification`}
                value={identificationMode}
                options={identificationChoices.map(([value, label]) => ({
                  value,
                  label: m(label),
                }))}
                onChange={(environmentIdentificationMode) =>
                  updateSettings({ environmentIdentificationMode })
                }
              />
            }
          />
        </SettingsFold>
      </SettingsSection>

      <TypographySection />
    </SettingsPageContainer>
  );
}
