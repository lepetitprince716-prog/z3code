import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { useEffect, useEffectEvent } from "react";

import {
  type ComposerThreadTarget,
  type DraftSessionState,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { useProjectClone } from "../../state/projectClones";
import { resolveLiveThreadBranchUpdate } from "../BranchToolbar.logic";

/** Records the checkout's branch in a draft, so it is still known after a reload while the machine is unreachable. */
export function useLiveDraftBranch(input: {
  readonly target: ComposerThreadTarget;
  readonly draft: DraftSessionState | null;
  readonly gitStatus: { readonly refName: string | null } | null;
}): void {
  const { target, draft, gitStatus } = input;
  const setDraftThreadContext = useComposerDraftStore((store) => store.setDraftThreadContext);
  // Until a clone finishes, the status names an unborn HEAD that the repository may never have.
  const clone = useProjectClone(
    draft ? scopeProjectRef(draft.environmentId, draft.projectId) : null,
  );
  // A draft for a new worktree holds the base the user picked, not the checkout's branch.
  const follows =
    draft !== null &&
    !(draft.envMode === "worktree" && draft.worktreePath === null) &&
    (clone === null || clone.phase === "done");
  const draftBranch = draft?.branch ?? null;
  const record = useEffectEvent((branch: string | null) => {
    if (draft === null) return;
    setDraftThreadContext(target, {
      branch,
      // Without this the store would take a recorded branch for one the user chose.
      environmentSelection: draft.environmentSelection ?? (draft.branch ? "manual" : "auto"),
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records the branch the live git status reports in the persisted draft
  useEffect(() => {
    if (!follows) return;
    const update = resolveLiveThreadBranchUpdate({ threadBranch: draftBranch, gitStatus });
    if (update) record(update.branch);
  }, [follows, draftBranch, gitStatus]);
}
