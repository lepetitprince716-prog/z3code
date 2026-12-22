import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { msg } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

const decimalFormatters = new Map<string, Intl.NumberFormat>();

function decimal(value: number, locale: string | undefined): string {
  const digits = Math.abs(value) < 10 ? 1 : 0;
  const key = `${locale ?? ""}:${digits}`;
  let formatter = decimalFormatters.get(key);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    decimalFormatters.set(key, formatter);
  }
  return formatter.format(value);
}

/** Seconds with one decimal below ten, for time to first token. */
export function formatMeterSeconds(milliseconds: number, locale?: string): string {
  return decimal(milliseconds / 1000, locale);
}

/** Tokens per second with one decimal below ten. */
export function formatMeterSpeed(tokensPerSecond: number, locale?: string): string {
  return decimal(tokensPerSecond, locale);
}

export function formatExactTokens(tokens: number, locale?: string): string {
  return tokens.toLocaleString(locale);
}

/** A turn's length. Under a second the exact figure says nothing. */
export function formatTurnDuration(durationMs: number, resolve: MessageResolver): string {
  return durationMs < 1_000 ? resolve(msg("under 1s")) : formatDuration(durationMs, resolve);
}
