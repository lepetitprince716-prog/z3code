import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource } from "@t3tools/contracts";
import { PlusIcon } from "lucide-react";
import { T, useGT, Var } from "gt-react";
import { memo } from "react";

import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useRowMenuOpen } from "./openRowMenu";
import { foldedThreadState, SidebarHeading } from "./SidebarHeading";

/** The folder's sidebar tree row; its thread rows name it as their parent. */
export function sidebarFolderRowId(projectKey: string) {
  return `folder:${projectKey}`;
}

/** A project folder in the boring sidebar. The count shows only while it is closed. */
export const SidebarProjectFolderHeader = memo(function SidebarProjectFolderHeader(props: {
  group: SidebarProjectSnapshot;
  collapsed: boolean;
  hiddenThreads: readonly EnvironmentThreadShell[];
  onToggle: (group: SidebarProjectSnapshot) => void;
  onNewThread: (group: SidebarProjectSnapshot) => void;
  onContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const { group, collapsed, hiddenThreads } = props;
  const rowId = sidebarFolderRowId(group.projectKey);
  const menuOpen = useRowMenuOpen(rowId);
  const lastVisitedAtById = useUiStateStore((store) => store.threadLastVisitedAtById);
  return (
    <li data-testid="sidebar-project-folder" className="list-none pt-2 first:pt-0">
      <SidebarHeading
        data-sidebar-row={rowId}
        onClick={() => props.onToggle(group)}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onContextMenu(
            group,
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          );
        }}
        icon={
          <ProjectFavicon
            project={group}
            fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
            className="size-3.5 shrink-0"
          />
        }
        label={group.displayName}
        state={foldedThreadState(hiddenThreads, lastVisitedAtById)}
        count={collapsed && hiddenThreads.length > 0 ? hiddenThreads.length : undefined}
        expanded={!collapsed}
        highlighted={menuOpen}
        action={
          <SharedTooltipTrigger
            render={
              <Button
                data-sidebar-action-for={rowId}
                tabIndex={-1}
                size="icon-micro"
                variant="ghost-muted"
                aria-label={gt`New thread in ${{ project: group.displayName }}`}
                onClick={() => props.onNewThread(group)}
              />
            }
            label={
              <>
                <T>
                  New thread in <Var>{group.displayName}</Var>
                </T>
              </>
            }
          >
            <PlusIcon aria-hidden className="size-3.5" />
          </SharedTooltipTrigger>
        }
      />
    </li>
  );
});
