import { describe, expect, it } from "vite-plus/test";

import { formatWorkspaceRelativePath } from "./filePathDisplay.ts";

describe("formatWorkspaceRelativePath", () => {
  it("shortens paths inside the workspace, not Windows paths outside it", () => {
    const workspaceRoot = "C:\\Users\\mike\\dev-stuff\\t3code";
    expect(
      formatWorkspaceRelativePath("C:\\Users\\mike\\.claude\\settings.json:3", workspaceRoot),
    ).toBe("C:/Users/mike/.claude/settings.json:3");
    expect(formatWorkspaceRelativePath("D:/data/report.csv", workspaceRoot)).toBe(
      "D:/data/report.csv",
    );
    expect(formatWorkspaceRelativePath("src/app.ts", workspaceRoot)).toBe("src/app.ts");
    expect(
      formatWorkspaceRelativePath(`${workspaceRoot.toLowerCase()}\\src\\app.ts:3`, workspaceRoot),
    ).toBe("src/app.ts:3");
  });
});
