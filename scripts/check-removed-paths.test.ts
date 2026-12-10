import { describe, expect, it } from "vite-plus/test";

import { findRevivedPaths, parseRemovedPaths } from "./check-removed-paths.ts";

describe("check-removed-paths", () => {
  it("skips comments and blank lines", () => {
    expect(parseRemovedPaths("# note\n\napps/desktop/\n  scripts/install.sh  \n")).toEqual([
      "apps/desktop/",
      "scripts/install.sh",
    ]);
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
});
