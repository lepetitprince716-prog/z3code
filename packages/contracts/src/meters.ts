import * as Schema from "effect/Schema";

import {
  NonNegativeInt,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ProviderDriverKind, ProviderInstanceId } from "./providerInstance.ts";
import { UsageDay } from "./usage.ts";

/**
 * Sums over turns, so meters for a turn, a thread, a day or several workstations add with
 * `addTurnMeters`. Token counts cover the main agent only; input includes cache reads and writes.
 */
export const TurnMeters = Schema.Struct({
  turns: NonNegativeInt,
  /** Turns whose provider reported input and output tokens; the token sums cover only these. */
  reportedTurns: NonNegativeInt,
  inputTokens: NonNegativeInt,
  outputTokens: NonNegativeInt,
  /** Absent when no counted turn reported cache reads. */
  cacheReadTokens: Schema.optionalKey(NonNegativeInt),
  /** Absent when no counted turn reported cache writes. */
  cacheWriteTokens: Schema.optionalKey(NonNegativeInt),
  /** Input tokens of the turns that reported cache reads: the cache hit rate's denominator. */
  cacheReadInputTokens: NonNegativeInt,
  /** Turns with a first content delta after the request, and the sum of those waits. */
  firstTokenTurns: NonNegativeInt,
  firstTokenMs: NonNegativeInt,
  /** Output tokens of turns with a first and a last delta, and the time between them. */
  streamedOutputTokens: NonNegativeInt,
  streamingMs: NonNegativeInt,
});
export type TurnMeters = typeof TurnMeters.Type;

export const EMPTY_TURN_METERS: TurnMeters = {
  turns: 0,
  reportedTurns: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadInputTokens: 0,
  firstTokenTurns: 0,
  firstTokenMs: 0,
  streamedOutputTokens: 0,
  streamingMs: 0,
};

const addKnown = (left: number | undefined, right: number | undefined) =>
  left === undefined && right === undefined ? undefined : (left ?? 0) + (right ?? 0);

export function addTurnMeters(left: TurnMeters, right: TurnMeters): TurnMeters {
  const cacheReadTokens = addKnown(left.cacheReadTokens, right.cacheReadTokens);
  const cacheWriteTokens = addKnown(left.cacheWriteTokens, right.cacheWriteTokens);
  return {
    turns: left.turns + right.turns,
    reportedTurns: left.reportedTurns + right.reportedTurns,
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    ...(cacheReadTokens === undefined ? {} : { cacheReadTokens }),
    ...(cacheWriteTokens === undefined ? {} : { cacheWriteTokens }),
    cacheReadInputTokens: left.cacheReadInputTokens + right.cacheReadInputTokens,
    firstTokenTurns: left.firstTokenTurns + right.firstTokenTurns,
    firstTokenMs: left.firstTokenMs + right.firstTokenMs,
    streamedOutputTokens: left.streamedOutputTokens + right.streamedOutputTokens,
    streamingMs: left.streamingMs + right.streamingMs,
  };
}

export interface TurnMeterRates {
  /** Cache-read tokens over all input tokens of the turns that reported cache reads, 0 to 1. */
  readonly cacheHitRate: number | null;
  /** Mean wait from sending the request to the first content delta, when long enough to be one. */
  readonly timeToFirstTokenMs: number | null;
  /** Output tokens over the time from the first delta to the last. */
  readonly outputTokensPerSecond: number | null;
}

/** No model answers faster; a shorter mean means the agent delivered its whole answer at once. */
const MIN_FIRST_TOKEN_MS = 50;

export function turnMeterRates(meters: TurnMeters): TurnMeterRates {
  const firstTokenMs =
    meters.firstTokenTurns > 0 ? meters.firstTokenMs / meters.firstTokenTurns : null;
  return {
    cacheHitRate:
      meters.cacheReadTokens !== undefined && meters.cacheReadInputTokens > 0
        ? meters.cacheReadTokens / meters.cacheReadInputTokens
        : null,
    timeToFirstTokenMs:
      firstTokenMs !== null && firstTokenMs >= MIN_FIRST_TOKEN_MS ? firstTokenMs : null,
    outputTokensPerSecond:
      meters.streamingMs > 0 ? meters.streamedOutputTokens / (meters.streamingMs / 1000) : null,
  };
}

/** Bytes a session's process tree sent and received. */
export const ProcessTreeNetwork = Schema.Struct({
  bytesSent: NonNegativeInt,
  bytesReceived: NonNegativeInt,
});
export type ProcessTreeNetwork = typeof ProcessTreeNetwork.Type;

/** Without `runId`, the whole thread's runs; with it, that run alone. */
export const ThreadMetersInput = Schema.Struct({
  threadId: ThreadId,
  runId: Schema.optionalKey(RunId),
});
export type ThreadMetersInput = typeof ThreadMetersInput.Type;

export const ThreadMeters = Schema.Struct({
  meters: TurnMeters,
  /** False while a counted turn is still running, so its meters can still change. */
  settled: Schema.Boolean,
  /** Null where the operating system exposes no per-process network counters. */
  network: Schema.NullOr(ProcessTreeNetwork),
});
export type ThreadMeters = typeof ThreadMeters.Type;

export const DailyTurnMetersInput = Schema.Struct({
  sinceDay: UsageDay,
  untilDay: UsageDay,
  sinceTime: Schema.optional(TrimmedNonEmptyString),
  untilTime: Schema.optional(TrimmedNonEmptyString),
  /** IANA zone that decides which day a turn belongs to. */
  timeZone: TrimmedNonEmptyString,
});
export type DailyTurnMetersInput = typeof DailyTurnMetersInput.Type;

/** One provider instance's turns in one day, or in one hour. */
export const TurnMetersPeriod = Schema.Struct({
  /** The day; for a read with exact times, the start of the hour, counted from `sinceTime`. */
  start: TrimmedNonEmptyString,
  providerInstanceId: ProviderInstanceId,
  meters: TurnMeters,
});
export type TurnMetersPeriod = typeof TurnMetersPeriod.Type;

/** The turns of one model in one project over the whole read. */
export const TurnMetersGroup = Schema.Struct({
  providerInstanceId: ProviderInstanceId,
  driver: Schema.NullOr(ProviderDriverKind),
  model: TrimmedNonEmptyString,
  projectId: Schema.NullOr(ProjectId),
  projectTitle: Schema.NullOr(Schema.String),
  meters: TurnMeters,
});
export type TurnMetersGroup = typeof TurnMetersGroup.Type;

export const DailyTurnMeters = Schema.Struct({
  /** Days with at least one turn, oldest first. */
  days: Schema.Array(Schema.Struct({ day: UsageDay, meters: TurnMeters })),
  /** The same turns by what they ran on. Absent from older servers. */
  breakdown: Schema.optionalKey(
    Schema.Struct({
      periods: Schema.Array(TurnMetersPeriod),
      groups: Schema.Array(TurnMetersGroup),
    }),
  ),
});
export type DailyTurnMeters = typeof DailyTurnMeters.Type;

export class TurnMetersReadError extends Schema.TaggedError<TurnMetersReadError>()(
  "TurnMetersReadError",
  {
    scope: Schema.Literals(["thread", "daily"]),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return this.scope === "thread"
      ? "Could not read this thread's meters."
      : "Could not read the daily meters.";
  }
}
