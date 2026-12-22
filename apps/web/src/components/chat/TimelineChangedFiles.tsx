import { repositoryFilePath, turnChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import { T, Var, useGT } from "gt-react";
import { use, useState } from "react";

import { cn } from "../../lib/utils";
import { useRightPanelStore } from "../../rightPanelStore";
import type { TurnDiffSummary } from "../../types";
import { TimelineRowCtx } from "./timelineRowContext";
import { DisclosureChevron, timelineCardClassName } from "./WorkLog";

const COLLAPSED_FILE_COUNT = 5;

/** What a turn changed: file name, folder and line counts, the first five until asked for more. */
export function TimelineChangedFiles({
  summary,
  rowId,
}: {
  readonly summary: TurnDiffSummary;
  readonly rowId: string;
}) {
  const gt = useGT();
  const { threadRef, workGroupViewState, onToggleWorkEntry } = use(TimelineRowCtx);
  const expandedKey = `changed-files:${rowId}`;
  const [expanded, setExpanded] = useState(() =>
    workGroupViewState.expandedEntries.has(expandedKey),
  );
  const { rootFiles, repositories, totals } = turnChanges(summary);
  const files = [
    ...rootFiles,
    ...repositories.flatMap((repository) =>
      repository.files.map((file) => ({
        ...file,
        path: repositoryFilePath(repository.relativePath ?? "", file.path),
      })),
    ),
  ];
  // One hidden file would take the row that says so.
  const folds = files.length > COLLAPSED_FILE_COUNT + 1;
  const shown = folds && !expanded ? files.slice(0, COLLAPSED_FILE_COUNT) : files;
  const toggle = () => {
    onToggleWorkEntry(rowId);
    if (expanded) workGroupViewState.expandedEntries.delete(expandedKey);
    else workGroupViewState.expandedEntries.add(expandedKey);
    setExpanded(!expanded);
  };
  return (
    <section
      aria-label={gt`Changed files`}
      className={cn(timelineCardClassName, "mt-3 tabular-nums")}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3">
        <p className="font-medium text-foreground">
          <T>
            Changed files{" "}
            <span className="font-normal text-secondary-label">
              <Var>{totals.count}</Var>
            </span>
          </T>
        </p>
        <LineCounts additions={totals.additions} deletions={totals.deletions} />
        <ul className="col-span-3 grid mt-1 grid-cols-subgrid">
          {shown.map(({ path, additions, deletions }) => {
            const slash = path.lastIndexOf("/");
            const row = (
              <>
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="max-w-full shrink-0 truncate text-muted-foreground">
                    {path.slice(slash + 1)}
                  </span>{" "}
                  {slash > 0 ? (
                    <span className="min-w-0 truncate text-xs text-secondary-label">
                      {path.slice(0, slash)}
                    </span>
                  ) : null}
                </span>
                <LineCounts additions={additions} deletions={deletions} />
              </>
            );
            return (
              <li key={path} className="col-span-3 grid grid-cols-subgrid">
                {threadRef ? (
                  <button
                    type="button"
                    onClick={() => useRightPanelStore.getState().openFile(threadRef, path)}
                    className="col-span-3 -mx-1.5 grid cursor-pointer grid-cols-subgrid items-center rounded-md px-1.5 py-0.5 text-start hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-10"
                  >
                    {row}
                  </button>
                ) : (
                  <span className="col-span-3 grid grid-cols-subgrid py-0.5">{row}</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {folds ? (
        <button
          type="button"
          aria-expanded={expanded}
          data-scroll-anchor-ignore
          onClick={toggle}
          className="relative -ms-1 mt-0.5 flex cursor-pointer items-center px-1 gap-1 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
        >
          {expanded ? (
            <T>Show fewer</T>
          ) : (
            <T>
              <Var>{files.length - COLLAPSED_FILE_COUNT}</Var> more
            </T>
          )}
          <DisclosureChevron expanded={expanded} />
        </button>
      ) : null}
    </section>
  );
}

function LineCounts(props: { readonly additions: number; readonly deletions: number }) {
  return (
    <>
      <span className="text-end text-diff-addition-foreground">
        {props.additions > 0 ? `+${formatDiffCount(props.additions)}` : null}
      </span>
      <span className="text-end text-diff-deletion-foreground">
        {props.deletions > 0 ? `−${formatDiffCount(props.deletions)}` : null}
      </span>
    </>
  );
}
