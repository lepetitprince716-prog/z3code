import { ClientSettingsSchema, type ClientSettings } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

import { getLocalStorageItem, setLocalStorageItem } from "./hooks/useLocalStorage";

const CLIENT_SETTINGS_STORAGE_KEY = "t3code:client-settings:v1";

/**
 * Every save stores all settings, so in what 0.1 stored, its defaults look like choices. The ones
 * that have changed since give way to today's.
 */
const DEFAULTS_OF_0_1: Record<string, unknown> = {
  fontSmoothing: true,
  glassOpacity: 80,
  language: "en",
  panelAnimationDurationMs: 0,
  sidebarWorkingShelfEnabled: true,
};

const StoredClientSettings = Schema.Record(Schema.String, Schema.Unknown).pipe(
  Schema.decodeTo(
    ClientSettingsSchema,
    SchemaTransformation.transform({
      decode: ({ defaultsOf, ...stored }): typeof ClientSettingsSchema.Encoded =>
        defaultsOf === undefined
          ? Object.fromEntries(
              Object.entries(stored).filter(([name, value]) => DEFAULTS_OF_0_1[name] !== value),
            )
          : stored,
      encode: (settings) => ({ ...settings, defaultsOf: "0.2" }),
    }),
  ),
);

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

export function readBrowserClientSettings(): ClientSettings | null {
  if (!hasWindow()) {
    return null;
  }

  return getLocalStorageItem(CLIENT_SETTINGS_STORAGE_KEY, StoredClientSettings);
}

export function writeBrowserClientSettings(settings: ClientSettings): void {
  if (!hasWindow()) {
    return;
  }

  setLocalStorageItem(CLIENT_SETTINGS_STORAGE_KEY, settings, StoredClientSettings);
}

/** Storage events fire only for other tabs' writes; a null key means storage was cleared. */
export function subscribeBrowserClientSettingsWrites(onChange: () => void): () => void {
  if (!hasWindow()) {
    return () => undefined;
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === CLIENT_SETTINGS_STORAGE_KEY || event.key === null) {
      onChange();
    }
  };
  const target = window;
  target.addEventListener("storage", handleStorage);
  return () => target.removeEventListener("storage", handleStorage);
}
