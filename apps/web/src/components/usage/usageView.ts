import {
  addTurnMeters,
  EMPTY_TURN_METERS,
  type EnvironmentId,
  ProviderDriverKind,
  type ServerProvider,
  type TurnMeters,
  type UsageProviderKind,
  type UsageSummaryInput,
} from "@t3tools/contracts";
import { usageDayOf } from "@t3tools/shared/usageFormat";
import {
  isModelCostUnknown,
  type DailyTotals,
  type HourlyTotals,
  type MergedUsage,
  type ModelTotals,
} from "@t3tools/shared/usageMerge";

import type { TurnMetersAnswer } from "../../state/meters";
import {
  sortUsageProviders,
  usageProviderOfInstance,
  usageProviderRef,
  type UsageProviderRef,
} from "./usageProviders";

/** Values of each provider, by the day or hour they fall in. */
export type UsagePeriods = ReadonlyMap<string, ReadonlyMap<string, number>>;

export interface TurnModel {
  readonly key: string;
  readonly model: string;
  readonly provider: UsageProviderRef;
  readonly meters: TurnMeters;
}

export interface TurnProject {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  /** Null for conversations outside any project. */
  readonly title: string | null;
  readonly meters: TurnMeters;
}

export interface TurnUsage {
  /** False when no workstation could report its turns: they are unknown then, not zero. */
  readonly known: boolean;
  /** Every provider with turns in the window, hidden ones included. */
  readonly providers: readonly UsageProviderRef[];
  readonly total: TurnMeters;
  /** Hours for a window with exact times that every server split by hour, otherwise days. */
  readonly resolution: "day" | "hour";
  readonly periods: ReadonlyMap<string, ReadonlyMap<string, TurnMeters>>;
  readonly models: readonly TurnModel[];
  readonly projects: readonly TurnProject[];
}

/** Stands for the turns of a server that does not say what they ran on. */
export const UNNAMED_PROVIDER: UsageProviderRef = {
  key: "",
  label: "",
  driverKind: ProviderDriverKind.make("unnamed"),
};

export const meterTokens = (meters: TurnMeters) => meters.inputTokens + meters.outputTokens;

/**
 * One view of the turns that several workstations recorded. A server that does not say what its
 * turns ran on still counts in the totals and the days, under a provider without a name.
 */
export function mergeTurnUsage(input: {
  readonly answers: readonly TurnMetersAnswer[];
  readonly providersOf: (environmentId: EnvironmentId) => readonly ServerProvider[];
  readonly hiddenProviders: ReadonlySet<string>;
  readonly window: Pick<UsageSummaryInput, "sinceTime" | "timeZone">;
}): TurnUsage {
  const { sinceTime, timeZone } = input.window;
  const hourly = sinceTime !== undefined;
  const byHour = hourly && input.answers.every(({ meters }) => meters.breakdown !== undefined);
  const providers: UsageProviderRef[] = [];
  const periods = new Map<string, Map<string, TurnMeters>>();
  const models = new Map<string, TurnModel>();
  const projects = new Map<string, TurnProject>();
  let total = EMPTY_TURN_METERS;

  const addPeriod = (start: string, provider: string, meters: TurnMeters) => {
    const period = periods.get(start) ?? new Map<string, TurnMeters>();
    period.set(provider, addTurnMeters(period.get(provider) ?? EMPTY_TURN_METERS, meters));
    periods.set(start, period);
    total = addTurnMeters(total, meters);
  };
  const add = <Entry extends { readonly key: string; readonly meters: TurnMeters }>(
    entries: Map<string, Entry>,
    entry: Entry,
  ) => {
    const known = entries.get(entry.key);
    entries.set(
      entry.key,
      known === undefined ? entry : { ...known, meters: addTurnMeters(known.meters, entry.meters) },
    );
  };

  for (const { environmentId, meters } of input.answers) {
    const { breakdown } = meters;
    if (breakdown === undefined) {
      if (meters.days.length > 0) providers.push(UNNAMED_PROVIDER);
      for (const day of meters.days) addPeriod(day.day, UNNAMED_PROVIDER.key, day.meters);
      continue;
    }
    const snapshots = input.providersOf(environmentId);
    const byInstance = new Map<string, UsageProviderRef>();
    for (const group of breakdown.groups) {
      const instanceId = group.providerInstanceId;
      const snapshot = snapshots.find((candidate) => candidate.instanceId === instanceId);
      const provider = usageProviderOfInstance({ instanceId, driver: group.driver, snapshot });
      byInstance.set(instanceId, provider);
      providers.push(provider);
      if (input.hiddenProviders.has(provider.key)) continue;
      const model = snapshot?.models.find((candidate) => candidate.slug === group.model);
      add(models, {
        key: `${provider.key}:${group.model}`,
        model: model?.name ?? group.model,
        provider,
        meters: group.meters,
      });
      add(projects, {
        key: `${environmentId}:${group.projectId}`,
        environmentId,
        title: group.projectTitle,
        meters: group.meters,
      });
    }
    for (const { start, providerInstanceId, meters } of breakdown.periods) {
      const provider = byInstance.get(providerInstanceId);
      if (provider === undefined || input.hiddenProviders.has(provider.key)) continue;
      // An hour counts for the day it starts on when another server knows only its days.
      addPeriod(hourly && !byHour ? usageDayOf(start, timeZone) : start, provider.key, meters);
    }
  }

  return {
    known: input.answers.length > 0,
    providers: sortUsageProviders(providers),
    total,
    resolution: byHour ? "hour" : "day",
    periods,
    models: [...models.values()],
    projects: [...projects.values()],
  };
}

export function turnPeriods(usage: TurnUsage, value: (meters: TurnMeters) => number): UsagePeriods {
  return new Map(
    [...usage.periods].map(([start, byProvider]) => [
      start,
      new Map([...byProvider].map(([provider, meters]) => [provider, value(meters)])),
    ]),
  );
}

export function transcriptPeriods(
  usage: MergedUsage,
  resolution: "day" | "hour",
  metric: "tokens" | "cost",
): UsagePeriods {
  const periods: readonly (DailyTotals | HourlyTotals)[] =
    resolution === "hour" ? usage.hourly : usage.daily;
  return new Map(
    periods.map((period) => [
      "hourStart" in period ? period.hourStart : period.day,
      new Map<string, number>(
        [...period.byProvider].map(([provider, totals]) => [
          provider,
          metric === "tokens" ? totals.totalTokens : totals.costUsd,
        ]),
      ),
    ]),
  );
}

/** A ranked entry of the lists by model and by project. */
export interface UsageRow {
  readonly key: string;
  readonly label: string;
  /** Tells apart entries of the same name, such as a project on two workstations. */
  readonly context?: string | undefined;
  readonly value: number;
  /** Says more than `value` can, such as a cost nobody knows. */
  readonly note?: string;
  readonly provider?: UsageProviderRef;
}

export const rankUsageRows = (rows: readonly UsageRow[]): readonly UsageRow[] =>
  rows
    .filter((row) => row.value > 0 || row.note !== undefined)
    .toSorted((left, right) => right.value - left.value || left.label.localeCompare(right.label));

export function transcriptModelRows(
  models: readonly ModelTotals[],
  metric: "tokens" | "cost",
  unpriced: string,
): readonly UsageRow[] {
  return rankUsageRows(
    models.map((model) => ({
      key: `${model.provider}:${model.model}`,
      label: model.model,
      provider: usageProviderRef(model.provider),
      value: metric === "tokens" ? model.totalTokens : model.costUsd,
      ...(metric === "cost" && isModelCostUnknown(model) ? { note: unpriced } : {}),
    })),
  );
}

/** The figures the page can show; null for one that nothing reported. */
export interface UsageFigures {
  readonly turns: number | null;
  readonly tokens: { readonly value: number; readonly source: "transcripts" | "turns" } | null;
  readonly cost: { readonly value: number; readonly unknown: boolean } | null;
}

/**
 * Conversation records count what an agent did outside z3code too, and turns count what agents
 * without readable records did, so the two are never added: tokens come from the records when
 * they hold any.
 */
export function usageFigures(turns: TurnUsage, transcripts: MergedUsage): UsageFigures {
  const { total } = turns;
  return {
    turns: turns.known ? total.turns : null,
    tokens:
      transcripts.totalTokens > 0
        ? { value: transcripts.totalTokens, source: "transcripts" }
        : total.reportedTurns > 0
          ? { value: meterTokens(total), source: "turns" }
          : null,
    cost:
      transcripts.records > 0
        ? { value: transcripts.costUsd, unknown: transcripts.costQuality.unpricedShare >= 1 }
        : null,
  };
}

export const transcriptProviders = (
  summaries: readonly { readonly buckets: readonly { readonly provider: UsageProviderKind }[] }[],
): readonly UsageProviderRef[] =>
  [
    ...new Set(summaries.flatMap((summary) => summary.buckets.map((bucket) => bucket.provider))),
  ].map(usageProviderRef);
