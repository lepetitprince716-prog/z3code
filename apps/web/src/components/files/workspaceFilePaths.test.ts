import { describe, expect, it } from "vite-plus/test";

import { resolveRepositoryPathForWorkspace } from "./workspaceFilePaths";

describe("resolveRepositoryPathForWorkspace", () => {
  it("preserves repository-relative paths in a separate worktree", () => {
    expect(
      resolveRepositoryPathForWorkspace({
        filePath: "frontend/Dockerfile",
        workspaceRoot: "/worktrees/feature",
        repositoryRoot: "/repo",
      }),
    ).toBe("frontend/Dockerfile");
  });

  it.each([
    {
      filePath: "Frontend/src\\index.ts",
      workspaceRoot: "C:\\repo\\frontend",
      repositoryRoot: "C:\\repo",
      expected: "src/index.ts",
    },
  ])(
    "resolves $filePath in $workspaceRoot",
    ({ filePath, workspaceRoot, repositoryRoot, expected }) => {
      expect(resolveRepositoryPathForWorkspace({ filePath, workspaceRoot, repositoryRoot })).toBe(
        expected,
      );
    },
  );

  it.each([
    {
      filePath: "/repo/frontend/src/index.ts",
      workspaceRoot: "/repo/frontend",
      expected: "src/index.ts",
    },
  ])(
    "opens absolute diff paths inside the workspace: $filePath",
    ({ filePath, workspaceRoot, expected }) => {
      expect(
        resolveRepositoryPathForWorkspace({
          filePath,
          workspaceRoot,
          repositoryRoot: workspaceRoot,
        }),
      ).toBe(expected);
    },
  );

  it.each(["backend/server.ts", "frontend2/app.ts", "frontend/../secret.ts", "/etc/passwd"])(
    "does not open an out-of-project diff path: %s",
    (filePath) => {
      expect(
        resolveRepositoryPathForWorkspace({
          filePath,
          workspaceRoot: "/repo/frontend",
          repositoryRoot: "/repo",
        }),
      ).toBeNull();
    },
  );
});
