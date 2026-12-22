import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { part, plural, useGT } from "gt-react";

import { useQuietThreadShells } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { Button } from "./ui/button";

/** How many other threads need the user, and the way to the next one. Absent when none do. */
export function WaitingThreadsButton({ currentThread }: { currentThread: ScopedThreadRef }) {
  const gt = useGT();
  const navigate = useNavigate();
  const currentKey = scopedThreadKey(currentThread);
  const waiting = useQuietThreadShells()
    .filter((thread) => {
      const status = resolveThreadListStatus(thread);
      return status === "approval" || status === "input";
    })
    .map((thread) => scopeThreadRef(thread.environmentId, thread.id))
    .filter((ref) => scopedThreadKey(ref) !== currentKey);
  const next = waiting[0];
  if (!next) return null;
  const count = waiting.length;
  return (
    <Button
      variant="ghost"
      size="compact"
      aria-label={gt`${plural(
        { count },
        {
          one: part`${{ count }} thread needs you. Open it.`,
          other: part`${{ count }} threads need you. Open the next one.`,
        },
      )}`}
      onClick={() =>
        void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(next) })
      }
    >
      <span aria-hidden className="size-2 rounded-full bg-attention" />
      <span className="tabular-nums">{count}</span>
    </Button>
  );
}
