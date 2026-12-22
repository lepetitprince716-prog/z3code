import {
  type DailyTurnMeters,
  EMPTY_TURN_METERS,
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  type TurnMeters,
  type TurnMetersGroup,
} from "@t3tools/contracts";
import type { MergedUsage } from "@t3tools/shared/usageMerge";
import { describe, expect, it } from "vite-plus/test";

import { mergeAnsweredUsage } from "../../state/usage";
import { labelledPeriods, niceScale } from "./UsageChart";
import {
  meterTokens,
  mergeTurnUsage,
  rankUsageRows,
  turnPeriods,
  UNNAMED_PROVIDER,
  usageFigures,
} from "./usageView";

const meters = (turns: number, inputTokens = 0): TurnMeters => ({
  ...EMPTY_TURN_METERS,
  turns,
  reportedTurns: inputTokens > 0 ? turns : 0,
  inputTokens,
});
const group = (
  instance: string,
  driver: string,
  model: string,
  project: string | null,
  value: TurnMeters,
): TurnMetersGroup => ({
  providerInstanceId: ProviderInstanceId.make(instance),
  driver: ProviderDriverKind.make(driver),
  model,
  projectId: project === null ? null : ProjectId.make(project),
  projectTitle: project,
  meters: value,
});
const period = (start: string, instance: string, value: TurnMeters) => ({
  start,
  providerInstanceId: ProviderInstanceId.make(instance),
  meters: value,
});

const current = {
  days: [{ day: "2026-12-10", meters: meters(6, 600) }],
  breakdown: {
    periods: [
      period("2026-12-10", "codex", meters(1, 100)),
      period("2026-12-10", "codex-work", meters(2, 200)),
      period("2026-12-10", "claude", meters(3, 300)),
    ],
    groups: [
      group("codex", "codex", "gpt", "Shop", meters(1, 100)),
      group("codex-work", "codex", "gpt", null, meters(2, 200)),
      group("claude", "claudeAgent", "opus", "Shop", meters(3, 300)),
    ],
  },
} as unknown as DailyTurnMeters;
const old = {
  days: [{ day: "2026-12-10", meters: meters(5) }],
} as unknown as DailyTurnMeters;

const merge = (
  answers: readonly DailyTurnMeters[],
  options: { hidden?: readonly string[]; hourly?: boolean } = {},
) =>
  mergeTurnUsage({
    answers: answers.map((answer, index) => ({
      environmentId: EnvironmentId.make(`workstation-${index}`),
      meters: answer,
    })),
    providersOf: () => [],
    hiddenProviders: new Set(options.hidden),
    window: { timeZone: "UTC", ...(options.hourly && { sinceTime: "2026-12-10T00:30:00.000Z" }) },
  });
const turnsOf = (usage: ReturnType<typeof merge>) =>
  Object.fromEntries(
    [...turnPeriods(usage, ({ turns }) => turns)].map(([start, values]) => [
      start,
      Object.fromEntries(values),
    ]),
  );

describe("mergeTurnUsage", () => {
  it("counts the accounts of one agent together", () => {
    const usage = merge([current]);
    expect(usage.providers.map(({ key }) => key)).toEqual(["codex", "claude"]);
    expect(turnsOf(usage)).toEqual({ "2026-12-10": { codex: 3, claude: 3 } });
    expect(usage.models.map(({ model, meters: { turns } }) => [model, turns])).toEqual([
      ["gpt", 3],
      ["opus", 3],
    ]);
    expect(usage.projects.map(({ title, meters: { turns } }) => [title, turns])).toEqual([
      ["Shop", 4],
      [null, 2],
    ]);
  });

  it("leaves a hidden agent out of every figure but still lists it", () => {
    const usage = merge([current], { hidden: ["codex"] });
    expect(usage.providers.map(({ key }) => key)).toEqual(["codex", "claude"]);
    expect(usage.total.turns).toBe(3);
    expect(usage.models).toHaveLength(1);
    expect(usage.projects.map(({ meters: { turns } }) => turns)).toEqual([3]);
  });

  it("still counts the days of a server that does not say what ran", () => {
    const usage = merge([current, old]);
    expect(usage.total.turns).toBe(11);
    expect(turnsOf(usage)).toEqual({
      "2026-12-10": { codex: 3, claude: 3, [UNNAMED_PROVIDER.key]: 5 },
    });
  });

  it("falls back to days when one server cannot split the last 24 hours", () => {
    const hours = {
      ...current,
      breakdown: {
        groups: current.breakdown!.groups,
        periods: [
          period("2026-12-10T08:30:00.000Z", "codex", meters(1, 100)),
          period("2026-12-10T09:30:00.000Z", "codex-work", meters(2, 200)),
          period("2026-12-10T23:30:00.000Z", "claude", meters(3, 300)),
        ],
      },
    };
    expect(merge([hours], { hourly: true }).resolution).toBe("hour");
    const mixed = merge([hours, old], { hourly: true });
    expect(mixed.resolution).toBe("day");
    expect(mixed.total.turns).toBe(11);
    expect(turnsOf(mixed)).toEqual({
      "2026-12-10": { codex: 3, claude: 3, [UNNAMED_PROVIDER.key]: 5 },
    });
    // A hidden agent is left out of the days and of the lists alike.
    const hidden = merge([hours, old], { hourly: true, hidden: ["codex"] });
    expect(hidden.total.turns).toBe(8);
    expect(hidden.models.map(({ model, meters: { turns } }) => [model, turns])).toEqual([
      ["opus", 3],
    ]);
  });
});

describe("usageFigures", () => {
  const none = mergeAnsweredUsage([]);
  const records = (patch: Partial<MergedUsage>): MergedUsage => ({ ...none, ...patch });

  it("leaves out what nothing reported instead of calling it zero", () => {
    expect(usageFigures(merge([old]), none)).toEqual({ turns: 5, tokens: null, cost: null });
  });

  it("does not call turns zero when no workstation could report them", () => {
    expect(usageFigures(merge([]), none).turns).toBeNull();
  });

  it("prefers the tokens of conversation records and never adds the two", () => {
    const turns = merge([current]);
    expect(usageFigures(turns, none).tokens).toEqual({ value: 600, source: "turns" });
    expect(usageFigures(turns, records({ totalTokens: 900 })).tokens).toEqual({
      value: 900,
      source: "transcripts",
    });
  });

  it("tells a cost nobody knows from a cost of zero", () => {
    const unknown = records({
      records: 2,
      costQuality: { ...none.costQuality, unpricedShare: 1 },
    });
    expect(usageFigures(merge([]), unknown).cost).toEqual({ value: 0, unknown: true });
    expect(usageFigures(merge([]), records({ records: 2 })).cost).toEqual({
      value: 0,
      unknown: false,
    });
  });
});

it("ranks rows by value and drops the ones with nothing to show", () => {
  const rows = rankUsageRows([
    { key: "a", label: "a", value: 0 },
    { key: "b", label: "b", value: 1 },
    { key: "c", label: "c", value: 0, note: "Unpriced" },
    { key: "d", label: "d", value: meterTokens(meters(1, 4)) },
  ]);
  expect(rows.map(({ key }) => key)).toEqual(["d", "b", "c"]);
});

describe("chart scale", () => {
  it("ends on a round value at or above the peak", () => {
    expect(niceScale(57, 1)).toEqual({ max: 60, ticks: [0, 20, 40, 60] });
    expect(niceScale(1, 1)).toEqual({ max: 1, ticks: [0, 1] });
    expect(niceScale(0, 1)).toEqual({ max: 1, ticks: [0] });
  });

  it("names the last period and spaces the others evenly", () => {
    expect(labelledPeriods(7)).toEqual([6, 5, 4, 3, 2, 1, 0]);
    expect(labelledPeriods(30)).toEqual([29, 24, 19, 14, 9, 4]);
  });
});
