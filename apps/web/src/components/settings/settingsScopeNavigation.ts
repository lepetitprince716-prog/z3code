import type { SearchMiddleware } from "@tanstack/react-router";

import { validateSettingsScopeSearch, type SettingsScopeSearch } from "./settingsScope";

export function validateSettingsRouteSearch(raw: Record<string, unknown>) {
  const scope = validateSettingsScopeSearch(raw);
  if (
    typeof raw.environmentId === "string" &&
    raw.environmentId.trim().length > 0 &&
    scope.machine === undefined &&
    scope.project === undefined
  ) {
    return { ...scope, machine: raw.environmentId };
  }
  return scope;
}

const SCOPE_KEYS = [
  "project",
  "machine",
  "checkout",
] as const satisfies readonly (keyof SettingsScopeSearch)[];
const TARGET_INPUT_KEYS = [...SCOPE_KEYS, "environmentId"];

export const retainSettingsScope: SearchMiddleware<SettingsScopeSearch> = ({ search, next }) => {
  const result = next(search);
  if (TARGET_INPUT_KEYS.some((key) => Object.hasOwn(result, key))) return result;
  const previousScope = Object.fromEntries(
    SCOPE_KEYS.filter((key) => search[key] !== undefined).map((key) => [key, search[key]]),
  );
  return { ...previousScope, ...result };
};

export const PROJECTS_SETTINGS_PATH = "/settings/projects";

/**
 * The selection the settings pages share. The Projects page keeps the project it shows in the URL
 * as well, which is no choice for the other pages, so only the workstation of its list counts.
 */
export function sharedSettingsScope(
  previous: SettingsScopeSearch,
  pathname: string,
  search: SettingsScopeSearch,
): SettingsScopeSearch {
  const { project, machine, checkout } = search;
  if (pathname === PROJECTS_SETTINGS_PATH) {
    return project !== undefined || machine === previous.machine ? previous : { machine };
  }
  return SCOPE_KEYS.every((key) => previous[key] === search[key])
    ? previous
    : { project, machine, checkout };
}

/** Where a click in the settings list leads: Projects opens its list, other pages the shared selection. */
export function settingsSectionSearch(
  to: string,
  { project, machine, checkout }: SettingsScopeSearch,
): SettingsScopeSearch {
  // Every key is set, so `retainSettingsScope` adds nothing.
  return to === PROJECTS_SETTINGS_PATH
    ? { project: undefined, machine, checkout: undefined }
    : { project, machine, checkout };
}
