import type { ThreadState } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentMachineKind } from "@t3tools/contracts";
import { formatModelSlugName } from "@t3tools/shared/model";
import { msg, part, plural, T, useMessages, Var } from "gt-react";
import {
  ArrowRightLeftIcon,
  CircleAlertIcon,
  FolderGit2Icon,
  GitBranchIcon,
  TerminalIcon,
} from "lucide-react";

import { type ProviderInstanceEntry, shouldShowInstanceBadge } from "../../providerInstances";
import type { SidebarThreadSummary } from "../../types";
import { formatWorktreePathForDisplay } from "../../worktreeCleanup";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { getTriggerDisplayModelName } from "../chat/providerIconUtils";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { ProjectFavicon, type ProjectFaviconProject } from "../ProjectFavicon";
import { ThreadHoverCard, ThreadHoverCardLine } from "../ThreadHoverCard";
import { ThreadStateLine } from "../ThreadStateMark";
import { MiddleTruncate } from "../ui/middle-truncate";
import { SidebarThreadHostPressureLine } from "./SidebarThreadHostPressure";

// The fields thread rows show. Provider status pushes refresh `checkedAt`,
// status and auth on every provider; leaving those out keeps each
// environment's map, and every memoized row, stable across them.
export type SidebarProviderEntry = Pick<
  ProviderInstanceEntry,
  "instanceId" | "driverKind" | "enabled" | "displayName" | "accentColor" | "models"
>;

/** What runs a thread, as its row and card name it. */
export function resolveSidebarThreadModel(
  thread: Pick<SidebarThreadSummary, "modelSelection" | "runtime">,
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>,
) {
  const instanceId = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  const provider = providerEntryByInstanceId.get(instanceId) ?? null;
  const model = provider?.models.find((entry) => entry.slug === thread.modelSelection.model);
  return {
    instanceId,
    provider,
    label: model
      ? getTriggerDisplayModelName(model, provider?.driverKind)
      : formatModelSlugName(thread.modelSelection.model),
  };
}

/** Everything about a thread its row has no room for, on hover. */
export function SidebarThreadCard({
  thread,
  state,
  project,
  projectIconFallbacks,
  projectDisplayName,
  environmentLabel,
  environmentMachine,
  providerEntryByInstanceId,
  onOtherBranch,
  terminalCount,
}: {
  thread: SidebarThreadSummary;
  state: ThreadState;
  project: ProjectFaviconProject | null;
  projectIconFallbacks: ReadonlyArray<ProjectFaviconProject>;
  projectDisplayName: string | null;
  environmentLabel: string | null;
  environmentMachine: EnvironmentMachineKind;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
  /** The project folder now has another branch checked out than the thread started on. */
  onOtherBranch: boolean;
  terminalCount: number;
}) {
  const m = useMessages();
  const model = resolveSidebarThreadModel(thread, providerEntryByInstanceId);
  const { provider } = model;
  const namesInstance =
    provider !== null && shouldShowInstanceBadge(provider, providerEntryByInstanceId.values());
  const worktreePath = thread.worktreePath?.trim();
  const previousProviderNames = thread.providerInstanceHistory
    .filter((instanceId) => instanceId !== model.instanceId)
    .map((instanceId) => providerEntryByInstanceId.get(instanceId)?.displayName ?? instanceId);
  return (
    <ThreadHoverCard
      title={thread.title}
      status={state === "read" ? null : <ThreadStateLine thread={thread} state={state} />}
    >
      {projectDisplayName ? (
        <ThreadHoverCardLine
          icon={
            project ? (
              <ProjectFavicon
                project={project}
                fallbackProjects={projectIconFallbacks}
                className="size-3.5 shrink-0"
              />
            ) : null
          }
        >
          {projectDisplayName}
        </ThreadHoverCardLine>
      ) : null}
      {environmentLabel ? (
        <ThreadHoverCardLine
          icon={<EnvironmentMachineIcon aria-hidden kind={environmentMachine} />}
        >
          {environmentLabel}
        </ThreadHoverCardLine>
      ) : null}
      {thread.branch ? (
        <ThreadHoverCardLine icon={<GitBranchIcon aria-hidden />}>
          <MiddleTruncate value={thread.branch} className="flex" />
        </ThreadHoverCardLine>
      ) : null}
      {worktreePath ? (
        <ThreadHoverCardLine icon={<FolderGit2Icon aria-hidden />}>
          <MiddleTruncate value={formatWorktreePathForDisplay(worktreePath)} className="flex" />
        </ThreadHoverCardLine>
      ) : null}
      {onOtherBranch ? (
        <ThreadHoverCardLine wraps icon={<CircleAlertIcon aria-hidden />}>
          <T>You're currently checked out on another branch.</T>
        </ThreadHoverCardLine>
      ) : null}
      {provider ? (
        <ThreadHoverCardLine
          icon={
            <ProviderInstanceIcon
              driverKind={provider.driverKind}
              displayName={provider.displayName}
              iconClassName="size-3.5 shrink-0"
            />
          }
        >
          {namesInstance ? `${model.label} · ${provider.displayName}` : model.label}
        </ThreadHoverCardLine>
      ) : null}
      {previousProviderNames.length > 0 ? (
        <ThreadHoverCardLine icon={<ArrowRightLeftIcon aria-hidden />}>
          <T>
            Handed off from <Var>{previousProviderNames.join(", ")}</Var>
          </T>
        </ThreadHoverCardLine>
      ) : null}
      {terminalCount > 0 ? (
        <ThreadHoverCardLine icon={<TerminalIcon aria-hidden />}>
          {m(
            msg`${plural(
              { count: terminalCount },
              {
                one: part`${{ count: terminalCount }} terminal process running`,
                other: part`${{ count: terminalCount }} terminal processes running`,
              },
            )}`,
          )}
        </ThreadHoverCardLine>
      ) : null}
      <SidebarThreadHostPressureLine environmentId={thread.environmentId} threadId={thread.id} />
    </ThreadHoverCard>
  );
}
