import { RECLAIMABLE_IDLE_MINUTES, type SessionLifecycleSettings } from "@t3tools/contracts";

export const RECLAIMABLE_IDLE_MS = RECLAIMABLE_IDLE_MINUTES * 60_000;
/** How often the limit and the pressure rule look again while they may still act. */
export const RECLAIM_CHECK_INTERVAL_MS = 60_000;

export interface WarmSessionState<Id> {
  readonly id: Id;
  /** Null while a turn runs. */
  readonly idleSinceMs: number | null;
}

export const hibernateAfterIdleMs = (settings: SessionLifecycleSettings) =>
  settings.hibernateAfterIdleMinutes * 60_000;

/** Idle long enough for the limit, the pressure rule and Free memory now, least recently used first. */
export function reclaimCandidates<Id>(
  sessions: ReadonlyArray<WarmSessionState<Id>>,
  nowMs: number,
): ReadonlyArray<WarmSessionState<Id>> {
  return sessions
    .filter(
      (session) =>
        session.idleSinceMs !== null && nowMs - session.idleSinceMs >= RECLAIMABLE_IDLE_MS,
    )
    .toSorted((left, right) => left.idleSinceMs! - right.idleSinceMs!);
}

/** How many sessions the limit and the pressure rule want hibernated now. */
export function automaticReclaimCount(input: {
  readonly warmCount: number;
  readonly settings: SessionLifecycleSettings;
  readonly memoryPressure: boolean;
}): number {
  const overLimit =
    input.settings.warmSessionLimit === null
      ? 0
      : Math.max(0, input.warmCount - input.settings.warmSessionLimit);
  const underPressure = input.settings.hibernateUnderMemoryPressure && input.memoryPressure ? 1 : 0;
  return Math.max(overLimit, underPressure);
}

/**
 * When the limit or the pressure rule should look next, or null when neither can act. While a
 * candidate exists it looks once a minute, because pressure and held work change without an
 * event; otherwise it waits for the next session to reach the reclaimable idle time.
 */
export function nextReclaimCheckAt<Id>(input: {
  readonly sessions: ReadonlyArray<WarmSessionState<Id>>;
  readonly settings: SessionLifecycleSettings;
  readonly nowMs: number;
}): number | null {
  const overLimit =
    input.settings.warmSessionLimit !== null &&
    input.sessions.length > input.settings.warmSessionLimit;
  if (!overLimit && !input.settings.hibernateUnderMemoryPressure) return null;
  let next: number | null = null;
  for (const session of input.sessions) {
    if (session.idleSinceMs === null) continue;
    const reclaimableAt = session.idleSinceMs + RECLAIMABLE_IDLE_MS;
    const at =
      reclaimableAt <= input.nowMs ? input.nowMs + RECLAIM_CHECK_INTERVAL_MS : reclaimableAt;
    if (next === null || at < next) next = at;
  }
  return next;
}
