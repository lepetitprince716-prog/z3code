import { useAtomMount } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";

import { useEnvironmentQuery } from "../../state/query";
import { vcsBranchRevalidation, vcsEnvironment } from "../../state/vcs";
import type { SidebarThreadSummary } from "../../types";
import { resolveLocalCheckoutBranchMismatch } from "../BranchToolbar.logic";
import { useRetainedValue, withoutRemovedCheckout } from "../Sidebar.logic";

/** The checkout a row's thread works in, read from git only while the row is `live`. */
export function useSidebarCheckout(
  thread: SidebarThreadSummary,
  project: EnvironmentProject | null,
  live: boolean,
) {
  const cwd = thread.worktreePath ?? project?.workspaceRoot ?? null;
  const target =
    live && (thread.branch != null || thread.worktreePath !== null) && cwd !== null
      ? { environmentId: thread.environmentId, cwd }
      : null;
  const query = useEnvironmentQuery(
    target === null
      ? null
      : vcsEnvironment.branch({ environmentId: target.environmentId, input: { cwd: target.cwd } }),
  );
  useAtomMount(vcsBranchRevalidation(target));
  const status = useRetainedValue(JSON.stringify([thread.environmentId, cwd]), query.data);
  return {
    checkoutThread: withoutRemovedCheckout(thread, status, project),
    onOtherBranch:
      resolveLocalCheckoutBranchMismatch({
        effectiveEnvMode: thread.worktreePath === null ? "local" : "worktree",
        activeWorktreePath: thread.worktreePath,
        activeThreadBranch: thread.branch,
        currentGitBranch: status?.refName ?? null,
      }) !== null,
  };
}
