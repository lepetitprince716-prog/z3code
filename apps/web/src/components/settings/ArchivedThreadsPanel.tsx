import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { ContextMenuSource, EnvironmentId } from "@t3tools/contracts";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { m as resolveMessage } from "~/i18n/messages";
import { settingsScopeEnvironmentLabel, settingsScopeEnvironmentLabels } from "./settingsScopeAxis";
import { ArchiveX, Trash2Icon } from "lucide-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { presentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useSettingsScope } from "./SettingsScopeContext";
import { useThreadActions } from "../../hooks/useThreadActions";
import { readLocalApi } from "../../localApi";
import {
  useArchivedThreadsError,
  useArchivedThreadSnapshots,
} from "../../lib/archivedThreadsState";
import { useRelativeTimeState } from "../../hooks/useRelativeTimeState";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";
import { SettingsListRow } from "./SettingsListRow";
import { useSearchableSetting } from "./settingsSearch";
import { ProjectFavicon } from "../ProjectFavicon";

import { msg, T, useGT, useMessages } from "gt-react";
import { type ReactNode, useRef, useState } from "react";
import { observeIntersection } from "~/lib/observeIntersection";
import { requestWorkspaceFocus } from "~/lib/workspaceFocus";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const ARCHIVE_ACTIONS = [
  {
    action: "unarchive",
    label: msg("Unarchive"),
    threadLabel: ({ title }: { title: string }) => msg`Unarchive ${{ title }}`,
    failureTitle: msg("Couldn't unarchive the thread"),
    Icon: ArchiveX,
  },
  {
    action: "delete",
    label: msg({ context: "verb, deletes a thread" })`Delete`,
    threadLabel: ({ title }: { title: string }) => msg`Delete ${{ title }}`,
    failureTitle: msg("Couldn't delete the thread"),
    Icon: Trash2Icon,
  },
] as const;
type ArchiveAction = (typeof ARCHIVE_ACTIONS)[number]["action"];

const ARCHIVED_ROW_CHUNK_SIZE = 50;
const ESTIMATED_ARCHIVED_ROW_PX = 52;

// Thousands of archived threads would mount at once, so each chunk of rows mounts only near the
// visible part of the settings scroller and otherwise keeps its last measured height.
function ArchivedThreadChunk(props: {
  readonly rowCount: number;
  readonly initiallyMounted: boolean;
  readonly renderRows: () => ReactNode;
}) {
  const { rowCount } = props;
  const [view, setView] = useState({
    near: props.initiallyMounted,
    rowHeight: ESTIMATED_ARCHIVED_ROW_PX,
  });
  return (
    <div
      ref={(node) => {
        if (!node) return;
        return observeIntersection(
          node,
          (entry) =>
            setView({
              near: entry.isIntersecting,
              rowHeight: entry.boundingClientRect.height / rowCount,
            }),
          { root: node.closest("[data-settings-page-scroll]"), rootMargin: "1200px 0px" },
        );
      }}
      style={view.near ? undefined : { height: view.rowHeight * rowCount }}
    >
      {view.near ? props.renderRows() : null}
    </div>
  );
}

// Plain text, because gt-react mistakes any component named RelativeTime inside <T> for its own.
function ArchivedAt({ timestamp }: { readonly timestamp: string }) {
  const gt = useGT();
  const relative = useRelativeTimeState(timestamp);
  return relative.status === "relative" ? gt`Archived ${{ time: relative.label }}` : null;
}

function archivedRowSelector(threadKey: string) {
  return `[data-archived-thread="${CSS.escape(threadKey)}"]`;
}

function ArchiveLoadError({ environmentId }: { readonly environmentId: EnvironmentId }) {
  return useArchivedThreadsError(environmentId);
}

export function ArchivedThreadsPanel() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const { scope, groups: projectGroups, environments } = useSettingsScope();
  const { unarchiveThread, confirmAndDeleteThread } = useThreadActions();
  const pendingActionsRef = useRef(new Set<string>());
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const {
    snapshots: archivedSnapshots,
    isLoading: isWaitingForArchive,
    refresh: refreshArchivedThreads,
  } = useArchivedThreadSnapshots(scope.environmentIds);

  const loadedIds = new Set(archivedSnapshots.map(({ environmentId }) => environmentId));
  const missing = environments.filter(
    ({ environmentId }) =>
      scope.environmentIds.includes(environmentId) && !loadedIds.has(environmentId),
  );
  const offline = missing.filter(({ connection }) => connection.phase !== "connected");
  const unloaded = missing.filter(({ connection }) => connection.phase === "connected");
  const isLoadingArchive = isWaitingForArchive && unloaded.length > 0;
  const environmentNames = (list: typeof missing) =>
    list.map((environment) => settingsScopeEnvironmentLabel(environment, environments)).join(", ");

  const { groups: archivedGroups, hasMultipleEnvironments } = (() => {
    const selectedProjectKeys =
      scope.kind === "project" || scope.kind === "checkout"
        ? new Set(scope.members.map((member) => `${member.environmentId}:${member.id}`))
        : null;
    const projectsByEnvironmentAndId = new Map(
      archivedSnapshots.flatMap(({ environmentId, snapshot }) =>
        snapshot.projects
          .filter(
            (project) =>
              selectedProjectKeys === null ||
              selectedProjectKeys.has(`${environmentId}:${project.id}`),
          )
          .map(
            (project) => [`${environmentId}:${project.id}`, { ...project, environmentId }] as const,
          ),
      ),
    );
    const environmentLabels = new Map(
      environments.map((environment) => {
        const { primary, secondary } = settingsScopeEnvironmentLabels(environment, environments);
        return [environment.environmentId, secondary ? `${primary} (${secondary})` : primary];
      }),
    );
    const threads = archivedSnapshots.flatMap(({ environmentId, snapshot }) =>
      snapshot.threads.map((thread) => ({
        ...presentThreadShell(environmentId, thread),
        environmentLabel: environmentLabels.get(environmentId) ?? environmentId,
      })),
    );
    const hasMultipleEnvironments =
      new Set(
        threads
          .filter((thread) =>
            projectsByEnvironmentAndId.has(`${thread.environmentId}:${thread.projectId}`),
          )
          .map((thread) => thread.environmentId),
      ).size > 1;
    const logicalGroupsByProjectKey = new Map(
      projectGroups.flatMap((group) =>
        group.memberProjectRefs.map(
          (member) => [`${member.environmentId}:${member.projectId}`, group] as const,
        ),
      ),
    );

    const archivedProjects = Array.from(projectsByEnvironmentAndId.values());
    const groups = new Map<
      string,
      {
        readonly project: (typeof archivedProjects)[number];
        readonly title: string;
        readonly threads: Array<(typeof threads)[number]>;
      }
    >();
    for (const project of archivedProjects) {
      const projectThreads: Array<(typeof threads)[number]> = [];
      for (const thread of threads) {
        if (thread.projectId === project.id && thread.environmentId === project.environmentId) {
          projectThreads.push(thread);
        }
      }
      if (projectThreads.length > 0) {
        const physicalProjectKey = `${project.environmentId}:${project.id}` as const;
        const logicalGroup = hasMultipleEnvironments
          ? logicalGroupsByProjectKey.get(physicalProjectKey)
          : undefined;
        const groupKey = logicalGroup?.projectKey ?? physicalProjectKey;
        const group = groups.get(groupKey);
        if (group) {
          group.threads.push(...projectThreads);
        } else {
          groups.set(groupKey, {
            project,
            title: logicalGroup?.displayName ?? project.title,
            threads: projectThreads,
          });
        }
      }
    }
    const sortedGroups = [];
    let firstRow = 0;
    for (const [key, group] of groups) {
      sortedGroups.push({
        ...group,
        key,
        firstRow,
        threads: group.threads.toSorted((left, right) => {
          const leftKey = left.archivedAt ?? left.createdAt;
          const rightKey = right.archivedAt ?? right.createdAt;
          return rightKey.localeCompare(leftKey) || right.id.localeCompare(left.id);
        }),
      });
      firstRow += group.threads.length;
    }
    return { groups: sortedGroups, hasMultipleEnvironments };
  })();

  type ArchivedThread = (typeof archivedGroups)[number]["threads"][number];

  const threadKeyOf = (thread: ArchivedThread) =>
    scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

  const reportFailure = (result: AtomCommandResult<unknown, unknown> | null, title: string) => {
    if (result?._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description:
          error instanceof Error
            ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
            : gt`An error occurred.`,
      }),
    );
  };

  const handleThreadAction = async (action: ArchiveAction, thread: ArchivedThread) => {
    const target = scopeThreadRef(thread.environmentId, thread.id);
    const key = scopedThreadKey(target);
    // Context menus can outlive their render, so checks and cleanup use the live set.
    const pending = pendingActionsRef.current;
    if (pending.has(key)) return;
    const keys = archivedGroups.flatMap(({ threads }) => threads.map(threadKeyOf));
    const neighbour = keys[keys.indexOf(key) + 1] ?? keys[keys.indexOf(key) - 1];
    pending.add(key);
    setPendingKeys(new Set(pending));
    const result = await settlePromise(async () => {
      const result = await (action === "unarchive"
        ? unarchiveThread(target)
        : confirmAndDeleteThread(target, thread.title));
      if (result._tag === "Success") {
        refreshArchivedThreads();
        // Waits until the row is gone, which it is not when a deletion was cancelled.
        if (neighbour !== undefined)
          requestWorkspaceFocus({
            area: "settings",
            selector: `[data-settings-page-scroll]:not(:has(${archivedRowSelector(key)})) ${archivedRowSelector(neighbour)} button`,
          });
      }
      return result;
    }).finally(() => {
      pending.delete(key);
      setPendingKeys(new Set(pending));
    });
    reportFailure(
      result._tag === "Failure" ? result : result.value,
      m(ARCHIVE_ACTIONS.find((entry) => entry.action === action)!.failureTitle),
    );
  };

  const handleContextMenu = async (
    thread: ArchivedThread,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => {
    const pending = pendingActionsRef.current;
    if (pending.has(threadKeyOf(thread))) return;
    const result = await settlePromise(async () => {
      const clicked = await readLocalApi()?.contextMenu.show(
        ARCHIVE_ACTIONS.map(({ action, label }) => ({
          id: action,
          label: m(label),
          destructive: action === "delete",
        })),
        position,
        source,
      );
      if (clicked === "unarchive" || clicked === "delete")
        await handleThreadAction(clicked, thread);
    });
    reportFailure(result, gt`Archived thread action failed`);
  };

  const renderRow = (thread: ArchivedThread) => {
    const threadKey = threadKeyOf(thread);
    return (
      <SettingsListRow
        data-archived-thread={threadKey}
        key={`${thread.environmentId}:${thread.id}`}
        onContextMenu={(event) => {
          event.preventDefault();
          void handleContextMenu(
            thread,
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          );
        }}
        title={thread.title}
        subtitle={
          <>
            {hasMultipleEnvironments ? `${thread.environmentLabel} · ` : null}
            <ArchivedAt timestamp={thread.archivedAt ?? thread.createdAt} />
          </>
        }
      >
        {ARCHIVE_ACTIONS.map(({ action, label, threadLabel, Icon }) => (
          <SharedTooltipTrigger
            key={action}
            render={
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-sm"
                aria-label={m(threadLabel({ title: thread.title }))}
                // Not `disabled`: that drops the focus, which then cannot move to the next row.
                aria-disabled={pendingKeys.has(threadKey) || undefined}
                onClick={() => void handleThreadAction(action, thread)}
              />
            }
            label={m(label)}
          >
            <Icon />
          </SharedTooltipTrigger>
        ))}
      </SettingsListRow>
    );
  };

  const retryButton = (
    <Button size="sm" variant="outline" onClick={refreshArchivedThreads}>
      <T>Try again</T>
    </Button>
  );

  return (
    <SettingsPageContainer>
      {archivedGroups.length === 0 ? (
        <SettingsSection
          id={isLoadingArchive ? undefined : searchableSetting("archive").id}
          title={searchableSetting("archive").title}
          hideTitle
        >
          {isLoadingArchive ? (
            <SettingsEmpty role="status" title={gt`Loading archived threads`} />
          ) : loadedIds.size === 0 && unloaded.length > 0 ? (
            <SettingsEmpty
              title={gt`Couldn't load archived threads`}
              description={<ArchiveLoadError environmentId={unloaded[0]!.environmentId} />}
            >
              {retryButton}
            </SettingsEmpty>
          ) : loadedIds.size === 0 && offline.length > 0 ? (
            <SettingsEmpty title={gt`No workstation is connected`} />
          ) : (
            <SettingsEmpty
              title={gt`No archived threads`}
              description={gt`Archive a thread to take it out of the sidebar without deleting it.`}
            />
          )}
        </SettingsSection>
      ) : (
        archivedGroups.map(({ key, project, title, firstRow, threads: projectThreads }, index) => (
          <SettingsSection
            key={key}
            id={index === 0 ? searchableSetting("archive").id : undefined}
            title={title}
            icon={<ProjectFavicon project={project} />}
          >
            {Array.from(
              { length: Math.ceil(projectThreads.length / ARCHIVED_ROW_CHUNK_SIZE) },
              (_, chunkIndex) => {
                const start = chunkIndex * ARCHIVED_ROW_CHUNK_SIZE;
                const rows = projectThreads.slice(start, start + ARCHIVED_ROW_CHUNK_SIZE);
                return (
                  <ArchivedThreadChunk
                    key={chunkIndex}
                    rowCount={rows.length}
                    initiallyMounted={firstRow + start < ARCHIVED_ROW_CHUNK_SIZE}
                    renderRows={() => rows.map(renderRow)}
                  />
                );
              },
            )}
          </SettingsSection>
        ))
      )}
      {loadedIds.size > 0 && !isLoadingArchive && missing.length > 0 ? (
        <div
          role="status"
          className="grid justify-items-start gap-1 px-4 text-xs text-muted-foreground"
        >
          {offline.length > 0 ? (
            <p>{gt`Not connected: ${{ environments: environmentNames(offline) }}`}</p>
          ) : null}
          {unloaded.length > 0 ? (
            <>
              <p>{gt`Couldn't load archived threads: ${{ environments: environmentNames(unloaded) }}`}</p>
              <p>
                <ArchiveLoadError environmentId={unloaded[0]!.environmentId} />
              </p>
              {retryButton}
            </>
          ) : null}
        </div>
      ) : null}
    </SettingsPageContainer>
  );
}
