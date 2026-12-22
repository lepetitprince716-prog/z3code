import type { ServerProviderUsageLimits, ServerProviderUsageWindow } from "@t3tools/contracts";
import { mFallback, msg } from "gt-i18n";
import type { M } from "gt-i18n";

import { type LimitPresentations, providersWithLimits, resetCountdown } from "./usageLimits.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** @public */
export function limitsNotice(
  limits: ServerProviderUsageLimits,
  resolve: M = mFallback,
): string | null {
  if (limits.unavailable?.reason === "unsupported") {
    return limits.unavailable.message ?? resolve(msg("This account has no subscription limits."));
  }
  if (limits.unavailable?.reason === "probeFailed") {
    return limits.unavailable.message ?? resolve(msg("Could not read limits."));
  }
  return limits.windows.length === 0 ? resolve(msg("No limits reported.")) : null;
}

const WINDOW_LABELS: Readonly<Record<string, string>> = {
  Session: msg("Session"),
  Weekly: msg("Weekly"),
  Monthly: msg("Monthly"),
  "Monthly credit limit": msg("Monthly credit limit"),
};

/** Servers name windows in English; names outside the usual ones are shown as they come. */
export function limitWindowLabel(
  window: ServerProviderUsageWindow,
  resolve: M = mFallback,
): string {
  const minutes = window.windowDurationMins;
  if (window.label === "Session" && minutes !== undefined && minutes > 0 && minutes % 60 === 0) {
    return resolve(msg`${{ hours: minutes / 60 }}-hour limit`);
  }
  const label = WINDOW_LABELS[window.label];
  return label === undefined ? window.label : resolve(label);
}

/** @public */
export function collectLimitNotices(
  presentations: LimitPresentations,
  resolve: M = mFallback,
): readonly string[] {
  const label = (environmentLabel: string, subject: string) =>
    presentations.size > 1 ? `${environmentLabel} · ${subject}` : subject;
  const notices = new Set<string>();
  for (const presentation of presentations.values()) {
    const environmentLabel = presentation.entry.target.label;
    for (const provider of providersWithLimits(presentation.serverConfig?.providers ?? [])) {
      const limits = provider.usageLimits;
      // A bare unsupported result means the account has no limits.
      if (limits?.unavailable?.reason === "unsupported" && !limits.unavailable.message) {
        continue;
      }
      const notice = limits ? limitsNotice(limits, resolve) : null;
      const name = provider.displayName?.trim() || String(provider.driver);
      if (notice) notices.add(`${label(environmentLabel, name)}: ${notice}`);
    }
  }
  return [...notices];
}

/** @public */
export function formatDuration(ms: number, resolve: M = mFallback): string {
  const remaining = Math.max(0, ms);
  const days = Math.floor(remaining / DAY);
  const hours = Math.floor((remaining % DAY) / HOUR);
  const minutes = Math.floor((remaining % HOUR) / MINUTE);
  if (days > 0) return resolve(msg`${{ days }}d ${{ hours }}h`);
  if (hours > 0) return resolve(msg`${{ hours }}h ${{ minutes }}m`);
  return resolve(msg`${{ minutes }}m`);
}

/**
 * `full` reads "resets in 2h 5m", `in` reads "in 2h 5m", `refill` reads "↻ 2h 5m".
 * @public
 */
export function formatResetsIn(
  window: ServerProviderUsageWindow,
  now: number,
  resolve: M = mFallback,
  style: "full" | "in" | "refill" = "full",
): string | null {
  const countdown = resetCountdown(window, now);
  if (countdown === null) return null;
  if (countdown.kind === "now") return resolve(msg("resets now"));
  if (countdown.kind === "momentarily") return resolve(msg("Resets momentarily"));
  const duration = formatDuration(countdown.ms, resolve);
  if (style === "in") {
    return resolve(msg({ context: "time until a usage window resets" })`in ${{ duration }}`);
  }
  if (style === "refill") return resolve(msg`↻ ${{ duration }}`);
  return resolve(msg`resets in ${{ duration }}`);
}
