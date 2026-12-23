import * as Schema from "effect/Schema";

import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";
import type { UsageMetric } from "./usageShortcuts";

const STORAGE_KEY = "t3code:usage-page-preferences:v1";
const UsagePagePreferencesSchema = Schema.Struct({
  // "limits" was a view of its own before the page showed limits above every metric.
  metric: Schema.Literals(["cost", "tokens", "limits", "turns"]),
  windowDays: Schema.Literals([1, 7, 30, 90]),
  hiddenProviders: Schema.optional(Schema.Array(Schema.String)),
});
type StoredPreferences = typeof UsagePagePreferencesSchema.Type;
type UsagePagePreferences = Omit<StoredPreferences, "metric"> & { readonly metric: UsageMetric };

const DEFAULT_PREFERENCES: UsagePagePreferences = { metric: "turns", windowDays: 30 };

export function readUsagePagePreferences(): UsagePagePreferences {
  try {
    const stored = getLocalStorageItem(STORAGE_KEY, UsagePagePreferencesSchema);
    if (stored === null) return DEFAULT_PREFERENCES;
    return { ...stored, metric: stored.metric === "limits" ? "turns" : stored.metric };
  } catch (error) {
    console.error("Could not read Usage page preferences.", error);
    return DEFAULT_PREFERENCES;
  }
}

export function saveUsagePagePreferences(preferences: UsagePagePreferences): void {
  try {
    setLocalStorageItem(STORAGE_KEY, preferences, UsagePagePreferencesSchema);
  } catch (error) {
    console.error("Could not save Usage page preferences.", error);
  }
}
