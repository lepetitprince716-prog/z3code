import { useGT } from "gt-react";
import { FolderIcon, XIcon } from "lucide-react";

import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";

/** Which projects the list is narrowed to, and the way back to all of them. */
export function SidebarProjectScope({
  projects,
  onClear,
}: {
  projects: ReadonlyArray<SidebarProjectSnapshot>;
  onClear: () => void;
}) {
  const gt = useGT();
  const [only] = projects;
  if (only === undefined) return null;
  return (
    <div className="mt-1 flex h-7 items-center gap-2 ps-2 pe-1 text-sm text-sidebar-foreground phone:h-10">
      {projects.length === 1 ? (
        <ProjectFavicon
          project={only}
          fallbackProjects={groupIconFallbacks(only.memberProjects, only)}
          className="size-4 shrink-0"
        />
      ) : (
        <FolderIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
      )}
      <span className="min-w-0 flex-1 truncate">
        {projects.map((project) => project.displayName).join(", ")}
      </span>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Show all projects`}
        onClick={onClear}
      >
        <XIcon className="size-3.5" />
      </Button>
    </div>
  );
}
