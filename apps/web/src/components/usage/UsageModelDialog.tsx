import { T, useGT, useLocale, plural, part } from "gt-react";
import { formatPercent, formatTokens, formatUsd } from "@t3tools/shared/usageFormat";
import { isModelCostUnknown, type ModelTotals } from "@t3tools/shared/usageMerge";

import {
  mergeAnsweredUsage,
  priceTableDates,
  type EnvironmentUsageStatus,
} from "../../state/usage";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { UsageChart, type UsageChartProps } from "./UsageChart";
import { UsageShareBar } from "./UsageShareBar";
import {
  cacheHitRate,
  costPerMillionTokens,
  costTypeSegments,
  formatUsdTick,
  speedCostSegments,
  tokenTypeSegments,
} from "./usageBreakdown";
import { usageProviderRef, usageProviderTones } from "./usageProviders";
import { transcriptPeriods } from "./usageView";

export type UsageTimeline = Pick<
  UsageChartProps,
  "periods" | "formatPeriod" | "formatReadoutPeriod"
>;

export function UsageModelDialog({
  model,
  environments,
  metric: chosenMetric,
  resolution,
  timeline,
  onSetPrice,
  onClose,
}: {
  readonly model: ModelTotals;
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly metric: "tokens" | "cost";
  readonly resolution: "day" | "hour";
  readonly timeline: UsageTimeline;
  readonly onSetPrice: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const usage = mergeAnsweredUsage(
    environments,
    (bucket) => bucket.provider === model.provider && bucket.model === model.model,
  );
  const provider = usageProviderRef(model.provider);
  const costUnknown = isModelCostUnknown(model);
  // An unknown cost is not zero, so its days show tokens.
  const metric = costUnknown ? "tokens" : chosenMetric;
  const hitRate = cacheHitRate(model);
  const perMillion = costPerMillionTokens(model);
  const priceDates = priceTableDates(environments);
  const stats = [
    {
      label: gt`Estimated cost`,
      value: costUnknown ? gt`Unpriced` : formatUsd(model.costUsd, locale),
    },
    { label: gt`Tokens`, value: formatTokens(model.totalTokens, locale) },
    perMillion === null ? null : { label: gt`Per 1M tokens`, value: formatUsd(perMillion, locale) },
    hitRate === null
      ? null
      : { label: gt`Cache hit`, value: formatPercent(hitRate, undefined, locale) },
  ].filter((stat) => stat !== null);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-3xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <ProviderInstanceIcon
              driverKind={provider.driverKind}
              displayName={provider.label}
              iconClassName="size-4"
            />
            <DialogTitle>{model.model}</DialogTitle>
          </div>
          <DialogDescription>
            {provider.label}
            {costUnknown
              ? ""
              : ` · ${gt`${{ share: formatPercent(model.costShare, undefined, locale) }} of cost`}`}
            {costUnknown || priceDates === ""
              ? ""
              : ` · ${gt`Prices as of ${{ date: priceDates }}`}`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-8">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
              {stats.map((stat) => (
                <div key={stat.label} className="flex min-w-0 flex-col gap-0.5">
                  <dt className="text-xs text-muted-foreground">{stat.label}</dt>
                  <dd className="text-xl font-semibold text-foreground">{stat.value}</dd>
                </div>
              ))}
            </dl>

            <UsageChart
              {...timeline}
              label={metric === "cost" ? gt`Estimated cost` : gt`Tokens`}
              providers={[provider]}
              tones={usageProviderTones([provider])}
              values={transcriptPeriods(usage, resolution, metric)}
              format={(value) =>
                metric === "cost" ? formatUsd(value, locale) : formatTokens(value, locale)
              }
              {...(metric === "cost"
                ? { formatTick: (value: number) => formatUsdTick(value, locale) }
                : {})}
              minStep={metric === "cost" ? 0.01 : 1}
            />

            <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {costUnknown ? null : (
                <UsageShareBar
                  label={gt`Cost by type`}
                  segments={costTypeSegments(usage.categoryCost)}
                  format={(value: number) => formatUsd(value, locale)}
                />
              )}
              <UsageShareBar
                label={gt`Tokens by type`}
                segments={tokenTypeSegments(model.tokens)}
                format={(value) => formatTokens(value, locale)}
              />
              {usage.speedCost.fast + usage.speedCost.ultrafast > 0 ? (
                <UsageShareBar
                  label={gt`Cost by speed`}
                  segments={speedCostSegments(usage.speedCost)}
                  format={(value: number) => formatUsd(value, locale)}
                  premiumUsd={usage.speedCost.premium}
                />
              ) : null}
            </div>
          </div>
        </DialogPanel>
        {model.unpricedTokens > 0 ? (
          <DialogFooter variant="bare" className="items-center sm:justify-between">
            <span className="text-xs text-muted-foreground sm:flex-1">
              {gt`${plural(
                { n: Math.round(model.unpricedTokens) },
                {
                  one: part`${{ tokens: formatTokens(model.unpricedTokens, locale) }} token has no known price`,
                  other: part`${{ tokens: formatTokens(model.unpricedTokens, locale) }} tokens have no known price`,
                },
              )}`}
            </span>
            <Button onClick={onSetPrice}>
              <T>Set price</T>
            </Button>
          </DialogFooter>
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}
