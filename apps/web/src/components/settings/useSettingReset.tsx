import { DEFAULT_UNIFIED_SETTINGS, type UnifiedSettings } from "@t3tools/contracts/settings";
import * as Equal from "effect/Equal";

import { SettingResetButton } from "./settingsLayout";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

/** Builds a row's `resetAction`: a button while the setting differs from its default. */
export function useSettingReset() {
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (key: keyof UnifiedSettings, ariaLabel: string) =>
    Equal.equals(settings[key] ?? null, DEFAULT_UNIFIED_SETTINGS[key] ?? null) ? null : (
      <SettingResetButton
        ariaLabel={ariaLabel}
        onClick={() => updateSettings({ [key]: DEFAULT_UNIFIED_SETTINGS[key] })}
      />
    );
}
