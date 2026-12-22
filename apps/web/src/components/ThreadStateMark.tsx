import { secondTick, toServerClock } from "@t3tools/client-runtime/clock";
import {
  formatWorkingDurationLabel,
  resolveThreadWorkingStartedAt,
  workingDurationShownMs,
} from "@t3tools/client-runtime/state/models";
import {
  THREAD_STATES,
  type ThreadState,
  type ThreadStateMark as Mark,
  type ThreadStateTone,
} from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId } from "@t3tools/contracts";
import { msg, useMessages } from "gt-react";
import { AlarmClockIcon, CircleAlertIcon, GaugeIcon, UnplugIcon } from "lucide-react";
import { type AnimationEvent, useSyncExternalStore } from "react";

import { useNowMinute } from "../hooks/useNowMinute";
import { cn } from "../lib/utils";
import { formatRelativeTime } from "../timestampFormat";
import type { SidebarThreadSummary } from "../types";

const TONES: Record<ThreadStateTone, { readonly dot: string; readonly text: string }> = {
  attention: { dot: "bg-attention", text: "text-attention-foreground" },
  unread: { dot: "bg-foreground", text: "text-foreground" },
  running: { dot: "bg-running", text: "text-running" },
  error: { dot: "bg-error", text: "text-error-foreground" },
  muted: { dot: "bg-muted-foreground", text: "text-muted-foreground" },
};

const ICONS: Record<Exclude<Mark, "dot" | "pulse">, typeof AlarmClockIcon> = {
  alert: CircleAlertIcon,
  limit: GaugeIcon,
  snooze: AlarmClockIcon,
  connection: UnplugIcon,
};

// Every running dot beats on the same clock, whenever its row appeared.
function synchronizePulse(event: AnimationEvent<HTMLElement>) {
  for (const animation of event.currentTarget.getAnimations()) {
    if ("animationName" in animation && animation.animationName === "status-pulse") {
      animation.startTime = 0;
    }
  }
}

/** A state's dot or icon. Without its words next to it, pass `labelled` so it says its name. */
export function ThreadStateMark({
  state,
  size = "list",
  labelled = false,
}: {
  state: ThreadState;
  size?: "list" | "card";
  labelled?: boolean;
}) {
  const m = useMessages();
  const { label, mark, tone } = THREAD_STATES[state];
  if (mark === null) return null;
  const name = labelled ? { role: "img", "aria-label": m(label) } : { "aria-hidden": true };
  if (mark === "dot" || mark === "pulse") {
    return (
      <span
        {...name}
        data-thread-state={state}
        className={cn(
          "inline-block shrink-0 rounded-full",
          size === "card" ? "size-2" : "size-1.5",
          TONES[tone].dot,
          mark === "pulse" && "motion-safe:animate-status-pulse",
        )}
        onAnimationStart={mark === "pulse" ? synchronizePulse : undefined}
      />
    );
  }
  const Icon = ICONS[mark];
  return (
    <Icon
      {...name}
      data-thread-state={state}
      className={cn("shrink-0", size === "card" ? "size-4" : "size-3.5", TONES[tone].text)}
    />
  );
}

/** Ticks by itself, so only the label renders again, and only when what it shows changes. */
function Elapsed({ environmentId, since }: { environmentId: EnvironmentId; since: number }) {
  const readShownMs = () =>
    workingDurationShownMs(toServerClock(environmentId, secondTick.getSnapshot()) - since);
  const shownMs = useSyncExternalStore(secondTick.subscribe, readShownMs, readShownMs);
  const m = useMessages();
  return formatWorkingDurationLabel(shownMs, m);
}

/** Ticks by itself. The minute is passed as the clock, so it is the formatter's input. */
export function ShortRelativeTime({ timestamp }: { timestamp: string }) {
  const nowMinute = useNowMinute();
  const m = useMessages();
  const parts = formatRelativeTime(timestamp, Date.parse(`${nowMinute}:00.000Z`), m);
  if (parts === null) return null;
  return parts.suffix === null ? m(msg({ context: "relative time" })`now`) : parts.value;
}

type StateThread = Pick<SidebarThreadSummary, "environmentId" | "latestRun" | "runtime">;

function runningSince(thread: StateThread, state: ThreadState): number | null {
  const startedAt =
    (state === "waiting" ? thread.latestRun?.completedAt : null) ??
    resolveThreadWorkingStartedAt(thread);
  const since = startedAt === null ? Number.NaN : Date.parse(startedAt);
  return Number.isNaN(since) ? null : since;
}

/** The end of a list row: what a thread waits for, how long it has run, or when it last moved. */
export function ThreadStateSlot({
  thread,
  state,
  word = null,
  short = false,
  timestamp,
}: {
  thread: StateThread;
  state: ThreadState;
  /** Says more than the state's own word, such as when a snoozed thread wakes. */
  word?: string | null;
  /** Leaves the state's word to its mark and says how long ago instead. */
  short?: boolean;
  timestamp: string | null;
}) {
  const m = useMessages();
  const { detail, label, mark, tone } = THREAD_STATES[state];
  const since = detail === "elapsed" ? runningSince(thread, state) : null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums",
        detail === "time" ? "text-secondary-label" : TONES[tone].text,
      )}
    >
      {mark === null ? null : <ThreadStateMark state={state} />}
      {since !== null ? (
        <Elapsed environmentId={thread.environmentId} since={since} />
      ) : word !== null ? (
        word
      ) : detail !== "time" && !short ? (
        m(label)
      ) : timestamp === null ? null : (
        <ShortRelativeTime timestamp={timestamp} />
      )}
    </span>
  );
}

/** A state in full, for cards and notices: its mark, its words and how long it has run. */
export function ThreadStateLine({ thread, state }: { thread: StateThread; state: ThreadState }) {
  const m = useMessages();
  const { label, mark, tone } = THREAD_STATES[state];
  if (mark === null) return null;
  const since = tone === "running" ? runningSince(thread, state) : null;
  return (
    <span className={cn("inline-flex items-center gap-2", TONES[tone].text)}>
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        <ThreadStateMark state={state} />
      </span>
      {m(label)}
      {since === null ? null : (
        <span className="text-secondary-label tabular-nums">
          <Elapsed environmentId={thread.environmentId} since={since} />
        </span>
      )}
    </span>
  );
}
