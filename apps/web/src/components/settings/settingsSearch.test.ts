import { describe, expect, it } from "vite-plus/test";
import { mFallback, type Msg } from "gt-react";

import {
  filterAvailableSettingsSearchItems,
  getSettingsSearchTargetScope,
  isSettingsSearchScopeAvailable,
  settingsSearchTargetStep,
  movedSettingsPath,
  searchSettings,
  settingsNavGroups,
  SETTINGS_NAV_LABELS,
  SETTINGS_SECTION_LABELS,
  type SettingsSearchItem,
} from "./settingsSearch";

const ITEMS: ReadonlyArray<SettingsSearchItem> = [
  {
    id: "word-wrap",
    title: "Word wrap",
    to: "/settings/general",
    searchTerms: ["long lines in code previews"],
  },
  {
    id: "network-access",
    title: "Network access",
    to: "/settings/access",
    searchTerms: ["remote pairing backend"],
  },
  {
    id: "providers",
    title: "Providers",
    to: "/settings/providers",
    searchTerms: ["claude codex agents"],
  },
  {
    id: "provider-updates",
    title: "Update checks",
    to: "/settings/general",
  },
  {
    id: "automatic-updates",
    title: "Automatic updates",
    to: "/settings/general",
  },
];

describe("searchSettings", () => {
  it("matches titles, sections, and remembered setting details", () => {
    expect(searchSettings("word", ITEMS).map((item) => item.id)).toEqual(["word-wrap"]);
    expect(searchSettings("network", ITEMS).map((item) => item.id)).toEqual(["network-access"]);
    expect(searchSettings("sharing", ITEMS).map((item) => item.id)).toEqual(["network-access"]);
    expect(searchSettings("claude", ITEMS).map((item) => item.id)).toEqual(["providers"]);
    expect(searchSettings("long lines", ITEMS).map((item) => item.id)).toEqual(["word-wrap"]);
    const spanish = (message: string | Msg) =>
      message === "Word wrap" ? "Ajuste de línea" : mFallback(message);
    expect(searchSettings("ajuste", ITEMS, spanish).map((item) => item.id)).toEqual(["word-wrap"]);
    const accessItems: ReadonlyArray<SettingsSearchItem> = [
      { id: "network-access", title: "Network access", to: "/settings/access" },
    ];
    for (const [section, nav] of [
      ["Delning och åtkomst", "Åtkomst"],
      ["Page title", "Navigation: localized suffix"],
    ] as const) {
      const translate = (message: string | Msg) =>
        message === SETTINGS_NAV_LABELS["/settings/access"]
          ? nav
          : message === SETTINGS_SECTION_LABELS["/settings/access"]
            ? section
            : mFallback(message);
      for (const query of [section, nav]) {
        expect(
          searchSettings(query, accessItems, translate).map((item) => item.id),
          query,
        ).toEqual(["network-access"]);
      }
    }
    for (const query of ["fallback", "fallback agent", "fallback model"]) {
      expect(searchSettings(query)[0]).toMatchObject({
        id: "fallback-model",
        to: "/settings/threads",
        scope: "environment-defaults",
      });
    }
  });

  it("follows an old link to the page its row moved to", () => {
    expect(movedSettingsPath("/settings/threads", "add-project-starts-in")).toBe(
      "/settings/projects",
    );
    expect(movedSettingsPath("/settings/threads", "fallback-model")).toBeNull();
  });

  it("shows the Tools page in nav and search", () => {
    const navPaths = settingsNavGroups.flatMap((group) => group.paths);
    const searchPaths = searchSettings(
      "mcp",
      filterAvailableSettingsSearchItems({
        hasEnvironment: true,
        hasProviderSettingsEnvironment: true,
        canManageLocalBackend: false,
        hasThreadAutoSettlement: false,
      }),
    ).map((item) => item.to);
    expect(navPaths).toContain("/settings/tools");
    expect(searchPaths).toContain("/settings/tools");
  });

  it("matches query words across fields and ranks the strongest result first", () => {
    expect(searchSettings("pairing remote", ITEMS).map((item) => item.id)).toEqual([
      "network-access",
    ]);
    expect(
      searchSettings("remote pairing")
        .slice(0, 2)
        .map((item) => item.id),
    ).toEqual(["network-access", "connections-environment"]);
  });

  it("hides settings whose controls are unavailable", () => {
    const available = filterAvailableSettingsSearchItems({
      hasEnvironment: false,
      hasProviderSettingsEnvironment: false,
      canManageLocalBackend: false,
      hasThreadAutoSettlement: false,
    });

    const gatedIds = new Set<string>([
      "follow-change-request-templates",
      "network-access",
      "review-guide-model",
      "review-guide-instructions",
      "source-control-writing-style",
      "auto-settle-inactive-threads",
      "auto-settle-merged-threads",
      "days-before-auto-settle",
      "linked-environments",
      "worktree-fast-checkout",
      "lid-sleep",
    ]);
    expect(available.map((item) => item.id).filter((id) => gatedIds.has(id))).toEqual([]);
  });

  it("finds keybinding commands by label, command id, and default key", () => {
    expect(searchSettings("toggle sidebar")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("sidebar.toggle")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("mod+b")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("copy reference")[0]).toMatchObject({
      id: "keybinding-thread.copyReference",
      to: "/settings/keybindings",
    });
  });

  it("opens Labs search results under All environments", () => {
    const labsItems = filterAvailableSettingsSearchItems({
      hasEnvironment: true,
      hasProviderSettingsEnvironment: true,
      canManageLocalBackend: true,
      hasThreadAutoSettlement: true,
      hasPrimaryEnvironment: true,
      hasPeerLinkHost: true,
      hasFastWorktreeCheckoutEnvironment: true,
      hasTextGeneratorsEnvironment: true,
    }).filter((item) => item.to === "/settings/labs");

    const blockedInAllScope = labsItems
      .filter(
        (item) =>
          !isSettingsSearchScopeAvailable(getSettingsSearchTargetScope(item.id)!.scope, "all"),
      )
      .map((item) => item.id);

    expect(blockedInAllScope).toEqual(["worktree-fast-checkout"]);
  });

  it("never asks where a setting applies when there is one workstation", () => {
    for (const scope of ["environment", "environment-defaults"] as const) {
      expect(settingsSearchTargetStep(scope, "all", true)).toBe("open");
      expect(settingsSearchTargetStep(scope, "project", true)).toBe("open-for-all-projects");
      expect(settingsSearchTargetStep(scope, "project", false)).toBe("choose-scope");
    }
    expect(settingsSearchTargetStep("environment", "all", false)).toBe("choose-scope");
  });

  it("opens commit writing targets from project and checkout scopes", () => {
    const scope = getSettingsSearchTargetScope("source-control-writing-style")!.scope;
    expect(isSettingsSearchScopeAvailable(scope, "project")).toBe(true);
    expect(isSettingsSearchScopeAvailable(scope, "checkout")).toBe(true);
  });
});
