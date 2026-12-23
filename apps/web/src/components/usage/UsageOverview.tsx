import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ServerConfig, UsageSummaryInput } from "@t3tools/contracts";
import { usageLoadingState } from "@t3tools/client-runtime/state/usage-progress";
import {
  enumerateDays,
  enumerateHourStarts,
  formatCount,
  formatDayShort,
  formatHourShort,
  formatPercent,
  formatTokens,
  formatUsd,
} from "@t3tools/shared/usageFormat";
import {
  formatRelativeHourShort,
  formatUsageContractMismatch,
  usageSourceMessages,
} from "@t3tools/shared/usageFormatCopy";
import type { MergedUsage } from "@t3tools/shared/usageMerge";
import { Atom } from "effect/reactivity";
import { T, useGT, useLocale, useMessages, Var, plural, part } from "gt-react";
import { type ReactNode, useEffect, useState } from "react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import type { ShownTurnMeters } from "../../state/meters";
import { environmentPresentations } from "../../state/presentation";
import {
  mergeAnsweredUsage,
  priceTableDates,
  type EnvironmentUsageStatus,
  type UsageView,
} from "../../state/usage";
import { resolveHour12 } from "../../timestampFormat";
import { InlineButton } from "../ui/button";
import { UsageAccessQuestion, type UsageAccessPrompt } from "./UsageAccessDialog";
import { UsageChart, UsageLegend, type UsageChartProps } from "./UsageChart";
import { TranscriptDetails, TurnDetails, UsageDetails } from "./UsageDetails";
import { UsageEmpty } from "./UsageEmpty";
import { UsageModelDialog, type UsageTimeline } from "./UsageModelDialog";
import { UsageRanking } from "./UsageRanking";
import { UsageTotals, type UsageTotal } from "./UsageTotals";
import { UsageAwayNotice } from "./UsageUnreadable";
import { breakdownHourLabel, formatUsdTick } from "./usageBreakdown";
import { sortUsageProviders, usageProviderTones, type UsageProviderRef } from "./usageProviders";
import { METRIC_OPTIONS, type UsageMetric } from "./usageShortcuts";
import {
  mergeTurnUsage,
  meterTokens,
  rankUsageRows,
  transcriptModelRows,
  transcriptPeriods,
  transcriptProviders,
  turnPeriods,
  UNNAMED_PROVIDER,
  usageFigures,
} from "./usageView";

/** Outside the page, so that opening and closing the dialog renders only its host. */
const openModelKeyAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("usage:open-model-key"),
);
const openModel = (key: string | null) => appAtomRegistry.set(openModelKeyAtom, key);

function ModelDialogHost({
  models,
  onSetPrices,
  ...props
}: Omit<Parameters<typeof UsageModelDialog>[0], "model" | "onSetPrice" | "onClose"> & {
  readonly models: MergedUsage["models"];
  readonly onSetPrices: (model: string) => void;
}) {
  const openKey = useAtomValue(openModelKeyAtom);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the shared open-model atom on unmount
  useEffect(() => () => openModel(null), []);
  const model = models.find(({ provider, model }) => `${provider}:${model}` === openKey);
  if (model === undefined) return null;
  return (
    <UsageModelDialog
      {...props}
      model={model}
      onSetPrice={() => {
        openModel(null);
        onSetPrices(model.model);
      }}
      onClose={() => openModel(null)}
    />
  );
}

/** How the days or hours of a window are listed and named. */
function useUsageTimeline(
  window: UsageSummaryInput,
  resolution: "day" | "hour",
): Required<UsageTimeline> & { readonly formatRowPeriod: (period: string) => string } {
  const locale = useLocale();
  const m = useMessages();
  const hour12 = usePrimarySettings((settings) => resolveHour12(settings.timestampFormat));
  const { sinceTime, untilTime, timeZone } = window;
  if (resolution === "day" || sinceTime === undefined || untilTime === undefined) {
    const formatDay = (day: string) => formatDayShort(day, locale);
    return {
      periods: enumerateDays(window.sinceDay, window.untilDay),
      formatPeriod: formatDay,
      formatReadoutPeriod: formatDay,
      formatRowPeriod: formatDay,
    };
  }
  const hours = enumerateHourStarts(sinceTime, untilTime);
  return {
    periods: hours,
    formatPeriod: (hour: string) => formatHourShort(hour, timeZone, hour12, locale),
    formatReadoutPeriod: (hour: string) =>
      formatRelativeHourShort(hour, untilTime, timeZone, hour12, m, locale),
    formatRowPeriod: (hour: string) => breakdownHourLabel(hour, hours, timeZone, hour12, locale),
  };
}

function useCoverageNotices(
  usage: UsageView,
  isAway: boolean,
  failedTurns: readonly EnvironmentId[],
): readonly string[] {
  const gt = useGT();
  const m = useMessages();
  const labels = new Map(
    usage.selectedEnvironments.map((environment) => [environment.environmentId, environment.label]),
  );
  return [
    ...usage.selectedEnvironments.flatMap((environment) => {
      if (environment.isConnected) {
        return environment.error === null
          ? []
          : [gt`${{ environment: environment.label }}: ${{ error: environment.error }}`];
      }
      // The notice above the figures speaks for each workstation that is away.
      if (isAway) return [];
      return [
        gt`${{ environment: environment.label }} is not connected, so its use is missing here.`,
      ];
    }),
    ...failedTurns.map(
      (id) =>
        gt`${{ environment: labels.get(id) }} could not report its turns, so they are missing here.`,
    ),
    ...usage.merged.contractMismatches.map((mismatch) =>
      formatUsageContractMismatch(labels.get(mismatch.environmentId) ?? "", mismatch, m),
    ),
    ...usageSourceMessages(
      usage.selectedEnvironments.flatMap((environment) => environment.summary?.sources ?? []),
      m,
    ),
  ];
}

/** Whether any selected workstation may read conversation records, so their figures are on the way. */
const readsTranscripts = (
  environments: readonly EnvironmentUsageStatus[],
  presentations: ReadonlyMap<
    EnvironmentId,
    { readonly serverConfig: Pick<ServerConfig, "settings"> | null }
  >,
) =>
  environments.some(({ environmentId }) =>
    Object.values(
      presentations.get(environmentId)?.serverConfig?.settings.providerInstances ?? {},
    ).some((instance) => instance.usageAccess === "allowed"),
  );

export function UsageOverview({
  turns,
  usage,
  isAway,
  window,
  environmentIds,
  metric: preferredMetric,
  hiddenProviders,
  shortcutHint,
  period,
  onSelectMetric,
  onHideProviders,
  onShowLongest,
  onSetPrices,
}: {
  readonly turns: ShownTurnMeters<UsageSummaryInput>;
  readonly usage: UsageView;
  /** No selected workstation can report; the figures are those that some of them reported before. */
  readonly isAway: boolean;
  /** The chosen window. What is shown can still belong to the one before. */
  readonly window: UsageSummaryInput;
  readonly environmentIds: readonly EnvironmentId[];
  readonly metric: UsageMetric;
  readonly hiddenProviders: ReadonlySet<string>;
  readonly shortcutHint: (
    command: (typeof METRIC_OPTIONS)[number]["command"],
  ) => string | undefined;
  readonly period: ReactNode;
  readonly onSelectMetric: (metric: UsageMetric) => void;
  readonly onHideProviders: (hidden: ReadonlySet<string>) => void;
  readonly onShowLongest: () => void;
  readonly onSetPrices: (model?: string) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const [isChoosingAccess, setIsChoosingAccess] = useState(false);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const { selectedEnvironments, shown } = usage;

  const turnUsage = mergeTurnUsage({
    answers: turns.read.answers,
    providersOf: (id) => presentations.get(id)?.serverConfig?.providers ?? [],
    hiddenProviders,
    window: turns.window,
  });
  const transcripts = shown?.merged ?? mergeAnsweredUsage([]);
  const recordedProviders = transcriptProviders(
    (shown?.environments ?? []).flatMap(({ summary }) => (summary === null ? [] : [summary])),
  );
  const figures = usageFigures(turnUsage, transcripts);
  const prompts: readonly UsageAccessPrompt[] = selectedEnvironments.flatMap((environment) =>
    environment.accessRequests.map((request) => ({
      environmentId: environment.environmentId,
      environmentLabel: environment.label,
      instanceId: request.instanceId,
      driver: request.driver,
    })),
  );
  const isReadingTranscripts =
    !isAway &&
    (shown === null ||
      shown.window !== window ||
      usageLoadingState(selectedEnvironments).partial) &&
    readsTranscripts(selectedEnvironments, presentations);
  const canAsk = prompts.length > 0;

  const formatOf = (metric: UsageMetric) => (value: number) =>
    metric === "turns"
      ? formatCount(value, locale)
      : metric === "tokens"
        ? formatTokens(value, locale)
        : formatUsd(value, locale);
  const labels = {
    turns: gt`Turns`,
    tokens: gt`Tokens`,
    cost: gt`Estimated cost`,
  };
  const turnProviders = turnUsage.providers.map((provider) =>
    provider === UNNAMED_PROVIDER ? { ...provider, label: gt`Other agents` } : provider,
  );
  const everyProvider = sortUsageProviders([...turnProviders, ...recordedProviders]);
  const isEmpty = everyProvider.length === 0 && turnUsage.known && !isReadingTranscripts;
  const totals = (["turns", "tokens", "cost"] as const).flatMap((metric): UsageTotal[] => {
    // Without turns, what the agents recorded themselves is all there can be to show.
    if (isEmpty && (metric === "turns" || !canAsk)) return [];
    const figure = figures[metric];
    const command = METRIC_OPTIONS.find((option) => option.value === metric)!.command;
    const total = { metric, label: labels[metric], shortcut: shortcutHint(command) };
    if (metric === "cost" && figures.cost?.unknown) {
      return [{ ...total, value: gt`No known price`, isNote: true }];
    }
    if (figure !== null) {
      const value = typeof figure === "number" ? figure : figure.value;
      return [{ ...total, value: formatOf(metric)(value) }];
    }
    if (metric === "turns") return [];
    if (isReadingTranscripts) return [{ ...total, value: null }];
    return canAsk ? [{ ...total, value: gt`Not allowed yet`, isNote: true }] : [];
  });
  const metric = totals.some((total) => total.metric === preferredMetric)
    ? preferredMetric
    : (totals[0]?.metric ?? "turns");
  const fromTranscripts =
    metric === "cost" || (metric === "tokens" && figures.tokens?.source !== "turns");
  const asksForAccess =
    canAsk && (isChoosingAccess || (metric !== "turns" && figures[metric] === null));
  const format = formatOf(metric);

  const shownWindow = fromTranscripts ? (shown?.window ?? window) : turns.window;
  const resolution = fromTranscripts ? (shownWindow.resolution ?? "day") : turnUsage.resolution;
  const timeline = useUsageTimeline(shownWindow, resolution);
  const values = fromTranscripts
    ? transcriptPeriods(transcripts, resolution, metric === "cost" ? "cost" : "tokens")
    : turnPeriods(turnUsage, metric === "tokens" ? meterTokens : (meters) => meters.turns);
  const valueOf = (provider: UsageProviderRef) =>
    [...values.values()].reduce((sum, period) => sum + (period.get(provider.key) ?? 0), 0);

  const tones = usageProviderTones(everyProvider);
  const legend = (fromTranscripts ? sortUsageProviders(recordedProviders) : turnProviders).filter(
    (provider) => hiddenProviders.has(provider.key) || valueOf(provider) > 0,
  );
  const charted = legend.filter((provider) => !hiddenProviders.has(provider.key));
  const toggleProvider = (provider: UsageProviderRef) => {
    const next = new Set(hiddenProviders);
    if (!next.delete(provider.key)) next.add(provider.key);
    // The chart always keeps one agent: hiding the last one brings the others back.
    if (legend.every(({ key }) => next.has(key))) for (const { key } of legend) next.delete(key);
    onHideProviders(next);
  };

  const chart: Omit<UsageChartProps, "providers"> = {
    label: labels[metric],
    // A lone series needs no telling apart, so it takes the full ink.
    tones: legend.length === 1 ? usageProviderTones(legend) : tones,
    periods: timeline.periods,
    values,
    format,
    ...(metric === "cost" ? { formatTick: (value: number) => formatUsdTick(value, locale) } : {}),
    formatPeriod: timeline.formatPeriod,
    formatReadoutPeriod: timeline.formatReadoutPeriod,
    minStep: metric === "cost" ? 0.01 : 1,
  };
  const isStale = shownWindow !== window || (fromTranscripts && isReadingTranscripts);
  const projectsByTokens = metric !== "turns" && turnUsage.total.reportedTurns > 0;
  const notices = useCoverageNotices(usage, isAway, isAway ? [] : turns.read.failed);
  const isUnknown = totals.length === 0;
  const periodLabel = resolution === "hour" ? gt`Hour` : gt`Day`;

  return (
    <>
      <section className="flex flex-col gap-4">
        {isAway ? (
          <UsageAwayNotice
            environments={selectedEnvironments}
            includedIds={new Set(turns.read.answers.map(({ environmentId }) => environmentId))}
          />
        ) : null}
        <UsageHeading period={period}>
          <UsageTotals
            label={gt`Usage metric`}
            totals={totals}
            selected={metric}
            stale={isStale}
            onSelect={(next) => {
              setIsChoosingAccess(false);
              onSelectMetric(next);
            }}
          />
        </UsageHeading>
        {asksForAccess ? (
          <UsageAccessQuestion prompts={prompts} />
        ) : isEmpty ? (
          <UsageEmpty environmentIds={environmentIds} onShowLongest={onShowLongest} />
        ) : isUnknown ? null : (
          <div
            aria-busy={isStale}
            className={cn(
              "flex flex-col gap-3 transition-opacity",
              isStale && "opacity-50 delay-150",
            )}
          >
            {legend.length > 1 || charted.length < legend.length ? (
              <UsageLegend
                providers={legend}
                tones={tones}
                hidden={hiddenProviders}
                valueOf={(provider) => format(valueOf(provider))}
                onToggle={toggleProvider}
              />
            ) : null}
            <UsageChart {...chart} providers={charted} />
          </div>
        )}
        {asksForAccess || isEmpty || isUnknown ? null : (
          <UsageSource
            usage={usage}
            metric={metric}
            fromTranscripts={fromTranscripts}
            isReading={isReadingTranscripts}
            canAsk={canAsk}
            onChooseAccess={() => setIsChoosingAccess(true)}
            onSetPrices={() => onSetPrices()}
          />
        )}
        {notices.map((notice) => (
          <p key={notice} className="text-xs text-secondary-label">
            {notice}
          </p>
        ))}
      </section>

      {asksForAccess || isEmpty || isUnknown ? null : (
        <>
          <div className="grid gap-x-12 gap-y-8 md:grid-cols-2">
            <UsageRanking
              key={`models:${metric}`}
              title={gt`By model`}
              unit={labels[metric]}
              rows={
                fromTranscripts
                  ? transcriptModelRows(
                      transcripts.models,
                      metric === "cost" ? "cost" : "tokens",
                      gt`Unpriced`,
                    )
                  : rankUsageRows(
                      turnUsage.models.map(({ key, model, provider, meters }) => ({
                        key,
                        label: model,
                        provider,
                        value: metric === "tokens" ? meterTokens(meters) : meters.turns,
                      })),
                    )
              }
              format={format}
              onOpen={fromTranscripts ? openModel : undefined}
            />
            <UsageRanking
              title={gt`By project`}
              unit={
                projectsByTokens
                  ? fromTranscripts
                    ? gt`Tokens in z3code`
                    : labels.tokens
                  : labels.turns
              }
              rows={rankUsageRows(
                turnUsage.projects.map(({ key, environmentId, title, meters }) => ({
                  key,
                  label: title ?? gt`No project`,
                  context:
                    selectedEnvironments.length > 1
                      ? selectedEnvironments.find((env) => env.environmentId === environmentId)
                          ?.label
                      : undefined,
                  value: projectsByTokens ? meterTokens(meters) : meters.turns,
                })),
              )}
              format={formatOf(projectsByTokens ? "tokens" : "turns")}
            />
          </div>
          <UsageDetails>
            {fromTranscripts ? (
              <TranscriptDetails
                usage={transcripts}
                metric={metric === "cost" ? "cost" : "tokens"}
                providers={charted}
                periods={values}
                periodLabel={periodLabel}
                formatPeriod={timeline.formatRowPeriod}
              />
            ) : (
              <TurnDetails
                usage={turnUsage}
                canAsk={canAsk}
                periodLabel={periodLabel}
                formatPeriod={timeline.formatRowPeriod}
              />
            )}
          </UsageDetails>
          <ModelDialogHost
            models={transcripts.models}
            environments={shown?.environments ?? selectedEnvironments}
            metric={metric === "cost" ? "cost" : "tokens"}
            resolution={resolution}
            timeline={timeline}
            onSetPrices={onSetPrices}
          />
        </>
      )}
    </>
  );
}

/** The totals with the period they cover, which stands above them where both don't fit in one row. */
export function UsageHeading({
  period,
  children,
}: {
  readonly period: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap-reverse sm:items-end sm:justify-between">
      <div className="min-w-0">{children}</div>
      {period}
    </div>
  );
}

/** Where the figures come from and what they leave out. Keeps its height while it loads. */
function UsageSource({
  usage,
  metric,
  fromTranscripts,
  isReading,
  canAsk,
  onChooseAccess,
  onSetPrices,
}: {
  readonly usage: UsageView;
  readonly metric: UsageMetric;
  readonly fromTranscripts: boolean;
  readonly isReading: boolean;
  readonly canAsk: boolean;
  readonly onChooseAccess: () => void;
  readonly onSetPrices: () => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  if (!fromTranscripts) return null;
  const { sessions, costQuality } = usage.shown?.merged ?? usage.merged;
  const priceDates = priceTableDates(usage.selectedEnvironments);
  const unpricedShare = formatPercent(costQuality.unpricedShare, undefined, locale);
  return (
    <p className="flex min-h-4 flex-wrap gap-x-2 gap-y-1 text-xs text-secondary-label">
      {isReading ? (
        <T>Reading conversation records…</T>
      ) : (
        <>
          <span>
            {metric !== "cost"
              ? gt`${plural(
                  { count: sessions },
                  {
                    one: part`From ${{ formatted: formatCount(sessions, locale) }} conversation record, use outside z3code included.`,
                    other: part`From ${{ formatted: formatCount(sessions, locale) }} conversation records, use outside z3code included.`,
                  },
                )}`
              : priceDates === ""
                ? gt`Estimated at API prices, not your subscription bill.`
                : gt`Estimated at API prices of ${{ date: priceDates }}, not your subscription bill.`}
          </span>
          {metric === "cost" && costQuality.unpricedShare > 0 ? (
            <span>
              <T>
                <Var>{unpricedShare}</Var> of the records have no known price.
              </T>
            </span>
          ) : null}
          {metric === "cost" ? (
            <InlineButton tone="muted" onClick={onSetPrices}>
              <T>Model prices</T>
            </InlineButton>
          ) : null}
          {canAsk ? (
            <InlineButton tone="muted" onClick={onChooseAccess}>
              <T>Include more agents</T>
            </InlineButton>
          ) : null}
        </>
      )}
    </p>
  );
}
