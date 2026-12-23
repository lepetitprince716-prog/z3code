import { turnChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import { buildFileLinkParentSuffixByPath } from "@t3tools/shared/fileLinks";
import { repositoryFilePath } from "@t3tools/shared/path";
import { T, Var, useGT } from "gt-react";
import { use, useState } from "react";

import { cn } from "../../lib/utils";
import { useRightPanelStore } from "../../rightPanelStore";
import type { TurnDiffSummary } from "../../types";
import { MiddleTruncate } from "../ui/middle-truncate";
import { findRevealRef } from "./markdownFindContext";
import { TimelineFindStepsCtx, TimelineRowCtx } from "./timelineRowContext";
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
  const suffixByPath = buildFileLinkParentSuffixByPath(files.map((file) => file.path));
  // One hidden file would take the row that says so.
  const folds = files.length > COLLAPSED_FILE_COUNT + 1;
  const shownCount = folds && !expanded ? COLLAPSED_FILE_COUNT : files.length;
  const finding = use(TimelineFindStepsCtx) !== null;
  const expand = (next: boolean) => {
    if (next) workGroupViewState.expandedEntries.add(expandedKey);
    else workGroupViewState.expandedEntries.delete(expandedKey);
    setExpanded(next);
  };
  const revealRef = findRevealRef(() => expand(true));
  const toggle = () => {
    onToggleWorkEntry(rowId);
    expand(!expanded);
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
          {(finding ? files : files.slice(0, shownCount)).map((file, index) => {
            const { path, additions, deletions } = file;
            const hidden = index >= shownCount;
            const slash = path.lastIndexOf("/");
            const row = (
              <>
                <span
                  data-thread-find-text={finding ? "" : undefined}
                  className="flex min-w-0 items-baseline gap-2"
                >
                  <span className="max-w-full shrink-0 truncate text-muted-foreground">
                    {path.slice(slash + 1)}
                  </span>{" "}
                  {slash > 0 ? (
                    <span className="flex min-w-0 text-xs text-secondary-label">
                      {finding ? (
                        <span className="min-w-0 wrap-anywhere">{path.slice(0, slash)}</span>
                      ) : (
                        <MiddleTruncate
                          value={path.slice(0, slash)}
                          // Where a name repeats, the part that tells its folders apart stays.
                          tail={suffixByPath.get(path)?.length}
                          showTitle={false}
                        />
                      )}
                    </span>
                  ) : null}
                </span>
                <LineCounts additions={additions} deletions={deletions} />
              </>
            );
            return (
              <li
                key={path}
                ref={hidden ? revealRef : undefined}
                hidden={hidden}
                className="col-span-3 grid grid-cols-subgrid"
              >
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
