import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { NonNegativeInt, ProviderSessionId, ThreadId } from "./baseSchemas.ts";
import { ProviderDriverKind, ProviderInstanceId } from "./providerInstance.ts";

const DEFAULT_HIBERNATE_AFTER_IDLE_MINUTES = 24 * 60;
export const DEFAULT_WARM_SESSION_LIMIT = 8;
/** The limit, the pressure rule and Free memory now only take sessions idle at least this long. */
export const RECLAIMABLE_IDLE_MINUTES = 30;

export const HibernateAfterIdleMinutes = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 30 * 24 * 60 }),
);
export const WarmSessionLimit = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 64 }));

export const SessionLifecycleSettings = Schema.Struct({
  /** A warm session hibernates after this long idle, whatever it holds. */
  hibernateAfterIdleMinutes: HibernateAfterIdleMinutes.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_HIBERNATE_AFTER_IDLE_MINUTES)),
  ),
  /** Null turns the limit off. */
  warmSessionLimit: Schema.NullOr(WarmSessionLimit).pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_WARM_SESSION_LIMIT)),
  ),
  hibernateUnderMemoryPressure: Schema.Boolean.pipe(
    Schema.withDecodingDefault(Effect.succeed(true)),
  ),
});
export type SessionLifecycleSettings = typeof SessionLifecycleSettings.Type;

export const SessionLifecycleSettingsPatch = Schema.Struct({
  hibernateAfterIdleMinutes: Schema.optionalKey(HibernateAfterIdleMinutes),
  warmSessionLimit: Schema.optionalKey(Schema.NullOr(WarmSessionLimit)),
  hibernateUnderMemoryPressure: Schema.optionalKey(Schema.Boolean),
});

export const SessionHibernationReason = Schema.Literals([
  "idle_threshold",
  "warm_limit",
  "memory_pressure",
  "free_memory",
]);
export type SessionHibernationReason = typeof SessionHibernationReason.Type;

/** A warm session that Free memory now would hibernate. */
export const FreeMemorySession = Schema.Struct({
  providerSessionId: ProviderSessionId,
  threadIds: Schema.Array(ThreadId),
  driver: ProviderDriverKind,
  instanceId: Schema.optionalKey(ProviderInstanceId),
  idleForMs: NonNegativeInt,
  /** It holds a listening server or background work, which stops with it. */
  holdsWork: Schema.Boolean,
});
export type FreeMemorySession = typeof FreeMemorySession.Type;

/** The start time is an opaque value from the workstation, not a wall-clock timestamp. */
export const ProcessIdentity = Schema.Struct({
  pid: NonNegativeInt,
  startTime: NonNegativeInt,
});
export type ProcessIdentity = typeof ProcessIdentity.Type;

/** A process left in the process group of a session that is no longer running. */
export const FreeMemoryOrphan = Schema.Struct({
  ...ProcessIdentity.fields,
  providerSessionId: ProviderSessionId,
});
export type FreeMemoryOrphan = typeof FreeMemoryOrphan.Type;

export const FreeMemoryPlan = Schema.Struct({
  sessions: Schema.Array(FreeMemorySession),
  orphans: Schema.Array(FreeMemoryOrphan),
});
export type FreeMemoryPlan = typeof FreeMemoryPlan.Type;

export const FreeMemoryResult = Schema.Struct({
  hibernated: Schema.Array(ProviderSessionId),
  /** Sessions the preview named that became busy, pinned or were asked something since. */
  skipped: Schema.Array(ProviderSessionId),
  stoppedOrphans: NonNegativeInt,
});
export type FreeMemoryResult = typeof FreeMemoryResult.Type;

export const SessionProcess = Schema.Struct({
  ...ProcessIdentity.fields,
  name: Schema.String,
  residentBytes: Schema.NullOr(NonNegativeInt),
  leader: Schema.Boolean,
  canStop: Schema.Boolean,
});
export type SessionProcess = typeof SessionProcess.Type;

export const ThreadProcessUsage = Schema.Struct({
  threadId: ThreadId,
  state: Schema.Literals(["active", "warm", "hibernated"]),
  processes: Schema.Array(SessionProcess),
  /**
   * Processes in the running session's process group; zero while hibernated. Null where the
   * process table cannot be read or the provider's process group is not tracked.
   */
  processCount: Schema.NullOr(NonNegativeInt),
  /** Resident memory of those processes; null where it cannot be read. */
  residentBytes: Schema.NullOr(NonNegativeInt),
});
export type ThreadProcessUsage = typeof ThreadProcessUsage.Type;

export const StopThreadProcessInput = Schema.Struct({
  threadId: ThreadId,
  ...ProcessIdentity.fields,
});
export type StopThreadProcessInput = typeof StopThreadProcessInput.Type;
