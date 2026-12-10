import { describe, expect, it } from "vite-plus/test";

import { findInvalidEntries, findRevivedPaths, parseRemovedPaths } from "./check-removed-paths.ts";

describe("check-removed-paths", () => {
  it("skips comments and blank lines", () => {
    expect(parseRemovedPaths("# note\n\napps/desktop/\n  scripts/install.sh  \n")).toEqual([
      "apps/desktop/",
      "scripts/install.sh",
    ]);
  });

  it("rejects entries that could never match a tracked file", () => {
    const invalid = [
      "/apps/desktop/",
      "./scripts/install.sh",
      "apps/../scripts/install.sh",
      "apps/desktop notes/",
      "patches/*-audio@*",
    ];
    expect(
      findInvalidEntries([
        ...invalid,
        "apps/desktop/",
        "scripts/install.sh",
        "patches/expo-audio@*",
      ]),
    ).toEqual(invalid);
  });

  it("reports files below a removed directory and exact removed files only", () => {
    const removed = ["apps/desktop/", "scripts/install.sh"];
    const tracked = [
      "apps/desktop/src/main.ts",
      "apps/desktop-notes.md",
      "scripts/install.sh",
      "scripts/install.sh.md",
      "apps/web/src/main.tsx",
    ];
    expect(findRevivedPaths(tracked, removed)).toEqual([
      "apps/desktop/src/main.ts",
      "scripts/install.sh",
    ]);
  });

  it("reports every path that starts with the text before a trailing star", () => {
    const removed = ["patches/expo-audio@*"];
    const tracked = [
      "patches/expo-audio@58",
      "patches/expo-audio@59-beta",
      "patches/expo-audio-kit@1",
      "patches/expo@58",
      "apps/web/src/main.tsx",
    ];
    expect(findRevivedPaths(tracked, removed)).toEqual([
      "patches/expo-audio@58",
      "patches/expo-audio@59-beta",
    ]);
  });
});
