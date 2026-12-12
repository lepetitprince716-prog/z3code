import { assert, it } from "@effect/vitest";

import { repositoryPathFromRemoteUrl } from "./SourceControlProvider.ts";

it.each([
  ["git@github.com:T3Tools/z3code.git", "T3Tools/z3code"],
  ["gitlab.com:T3Tools/platform/z3code", "T3Tools/platform/z3code"],
  ["https://github.com/T3Tools/z3code.git", "T3Tools/z3code"],
  ["https://dev.azure.com/Acme/My Project/_git/My Repo", "Acme/My Project/_git/My Repo"],
  ["ssh://git@git.example.test/Team Repos/My App.git", "Team Repos/My App"],
  ["https://dev azure.com/Acme/Repo", null],
  ["https://dev.azure.com/Acme/My\tProject/_git/My Repo", null],
  ["https://dev.azure.com/Acme/ /My Repo", null],
  ["C:/repos/z3code", null],
  ["file:///tmp/T3Tools/z3code.git", null],
])("reads the repository path of %s", (remoteUrl, expected) => {
  assert.strictEqual(repositoryPathFromRemoteUrl(remoteUrl), expected);
});
