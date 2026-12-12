// @effect-diagnostics nodeBuiltinImport:off - Tests exercise root env file precedence directly.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { loadRepoEnv } from "./repo-env.ts";

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    NodeFS.rmSync(directory, { recursive: true, force: true });
  }
});

describe("loadRepoEnv", () => {
  it("applies process, root local, and root precedence in that order", () => {
    const repoRoot = makeTemporaryDirectory();
    NodeFS.writeFileSync(NodePath.join(repoRoot, ".env"), "SETTING=root\nROOT_ONLY=yes\n");
    NodeFS.writeFileSync(NodePath.join(repoRoot, ".env.local"), "SETTING=local\n");
    expect(loadRepoEnv({ baseEnv: {}, repoRoot })).toEqual({ SETTING: "local", ROOT_ONLY: "yes" });
    expect(loadRepoEnv({ baseEnv: { SETTING: "shell" }, repoRoot })).toEqual({
      SETTING: "shell",
      ROOT_ONLY: "yes",
    });
  });
});

function makeTemporaryDirectory() {
  const directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "z3code-repo-env-"));
  temporaryDirectories.push(directory);
  return directory;
}
