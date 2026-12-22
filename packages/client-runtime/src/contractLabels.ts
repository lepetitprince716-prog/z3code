/**
 * Translatable copies of the English labels in `@t3tools/contracts` helpers. Same ids, same
 * English; apps call these instead of the contracts helpers so the text follows the UI language.
 */
import {
  type ProviderRuntimeModeLimit,
  RUN_STOPPED_BY_PROVIDER_REASON,
  RUN_STOPPED_BY_USER_REASON,
  type RuntimeMode,
  type WorktreeSetupStageId,
  worktreeSetupStageLabel as contractsWorktreeSetupStageLabel,
} from "@t3tools/contracts";
import type { IdleCompactionMode } from "@t3tools/contracts/settings";
import { mFallback, msg, type Msg } from "gt-i18n";
import type { M } from "gt-i18n";

// Contracts decides each stage's English label; this table only makes that text translatable.
const WORKTREE_SETUP_STAGE_LABELS: Readonly<Record<string, string>> = {
  "Check out files": msg("Check out files"),
  "Run setup script": msg("Run setup script"),
  "Start agent": msg("Start agent"),
};

/** @public */
export function worktreeSetupStageLabel(id: WorktreeSetupStageId, resolve: M = mFallback): string {
  const english = contractsWorktreeSetupStageLabel(id);
  return resolve(WORKTREE_SETUP_STAGE_LABELS[english] ?? english);
}

// The server stores these in English. Anything else is an agent's own words and shows as written.
const SERVER_TEXT_LABELS: Readonly<Record<string, string>> = {
  [RUN_STOPPED_BY_USER_REASON]: msg("Stopped by user"),
  [RUN_STOPPED_BY_PROVIDER_REASON]: msg("Stopped by the provider"),
  "Provider error": msg("Provider error"),
  "Message is too long": msg("Message is too long"),
  "Cannot compact an empty thread": msg("Cannot compact an empty thread"),
  "Couldn't recreate thread workspace": msg("Couldn't recreate thread workspace"),
  "Couldn't set up restored workspace": msg("Couldn't set up restored workspace"),
  "Couldn't read thread state": msg("Couldn't read thread state"),
  "Provider turn recovery failed": msg("Provider turn recovery failed"),
  "Provider session failed to open": msg("Provider session failed to open"),
  "Nothing to compact yet": msg("Nothing to compact yet"),
  "Provider turn failed to start": msg("Provider turn failed to start"),
  "Turn failed to start": msg("Turn failed to start"),
  "Recovered context": msg("Recovered context"),
  "Native fork failed": msg("Native fork failed"),
  "Native resume is unavailable": msg("Native resume is unavailable"),
  "Queued provider could not start": msg("Queued provider could not start"),
  "Steer delivery not confirmed": msg("Steer delivery not confirmed"),
  "Answer delivery not confirmed": msg("Answer delivery not confirmed"),
  "Workspace preparation cancelled": msg("Workspace preparation cancelled"),
  "Workspace preparation failed": msg("Workspace preparation failed"),
  "Stopped to apply /goal": msg("Stopped to apply /goal"),
  "Stopped to send a new message": msg("Stopped to send a new message"),
  "Killed: out of memory.": msg("Killed: out of memory."),
  "Claude API rate limit reached. Try again later.": msg(
    "Claude API rate limit reached. Try again later.",
  ),
  "Cancelled because the server restarted before the provider work completed.": msg(
    "Cancelled because the server restarted before the provider work completed.",
  ),
  "Cancelled because the server shut down before the provider work completed.": msg(
    "Cancelled because the server shut down before the provider work completed.",
  ),
};

export function serverTextLabel(text: string, resolve: M = mFallback): string {
  const label = SERVER_TEXT_LABELS[text];
  return label === undefined ? text : resolve(label);
}

/** Why a provider cannot run `mode` in the current folder, or undefined when it can. */
export function providerRuntimeModeLimitMessage(
  limits: ReadonlyArray<ProviderRuntimeModeLimit> | undefined,
  mode: RuntimeMode,
  resolve: M = mFallback,
): string | undefined {
  const limit = limits?.find((candidate) => candidate.mode === mode);
  if (limit === undefined) return undefined;
  // Only Claude's auto mode reports limits today.
  switch (limit.reason) {
    case "managed-settings":
      return resolve(msg("Your organization's Claude settings turn auto mode off."));
    case "user-settings":
      return resolve(msg("Your Claude settings turn auto mode off."));
    case "project-settings":
      return resolve(msg("This project's Claude settings turn auto mode off."));
    case "settings":
      return resolve(msg("Claude's settings turn auto mode off."));
  }
}

const IDLE_COMPACTION_MODE_LABELS: Record<IdleCompactionMode | "default", string | Msg> = {
  default: msg("Use default"),
  onReturn: msg("When you return"),
  beforeCacheExpires: msg("Before the cache expires (beta)"),
  off: msg({ context: "idle compaction mode" })`Never`,
};

/** @public Labels for `IDLE_COMPACTION_MODES` values, plus the per-instance "default". */
export function idleCompactionModeLabel(
  mode: IdleCompactionMode | "default",
  resolve: M = mFallback,
): string {
  return resolve(IDLE_COMPACTION_MODE_LABELS[mode]);
}
