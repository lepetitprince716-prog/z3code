import { workspaceAreaProps } from "../lib/workspaceFocus";
import { T, useGT } from "gt-react";
import { FolderPlusIcon } from "lucide-react";

import { openCommandPalette } from "../commandPaletteBus";
import { useScratchProject } from "../hooks/useScratchProject";
import { usePrimaryEnvironmentId } from "../state/environments";
import { START_TITLE_CLASS } from "./chat/DraftHeroHeadline";
import { Button } from "./ui/button";
import { SidebarInset } from "./ui/sidebar";

export function NoProjectsHero() {
  const gt = useGT();
  const contentArea = workspaceAreaProps("home", 1, gt`Home`);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { scratchEnvironmentId, startScratchThread } = useScratchProject();
  const scratchTargetEnvironmentId = scratchEnvironmentId(primaryEnvironmentId);

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-8">
        <h1 className={START_TITLE_CLASS}>
          <T>What should we work on?</T>
        </h1>
        <div className="flex flex-col items-center gap-2">
          <Button onClick={() => openCommandPalette({ open: "add-project" })}>
            <FolderPlusIcon />
            <T>Add project</T>
          </Button>
          {scratchTargetEnvironmentId === null ? null : (
            <Button
              variant="ghost-muted"
              onClick={() => void startScratchThread(scratchTargetEnvironmentId)}
            >
              <T>Start without a project</T>
            </Button>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
