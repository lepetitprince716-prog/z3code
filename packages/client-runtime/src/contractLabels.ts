/**
 * Translatable copies of the English labels in `@t3tools/contracts` helpers. Same ids, same
 * English; apps call these instead of the contracts helpers so the text follows the UI language.
 */
import {
  type ProviderRuntimeModeLimit,
  RUN_STOPPED_BY_PROVIDER_REASON,
  RUN_STOPPED_BY_USER_REASON,
  type RuntimeMode,
  type ServerProviderCompatibilityAdvisory,
  type WorktreeSetupStageId,
  worktreeSetupStageLabel as contractsWorktreeSetupStageLabel,
} from "@t3tools/contracts";
import type { IdleCompactionMode } from "@t3tools/contracts/settings";
import { parseClaudeResumeCompactionQuestion } from "@t3tools/shared/claudeCompaction";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { mFallback, msg, type Msg } from "gt-i18n";
import type { M } from "gt-i18n";

import { knownServerText } from "./errors/serverSentences.ts";
import { type Marked, resolveMarkedText } from "./errors/translatable.ts";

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
  "This ACP agent has not been checked yet.": msg("This ACP agent has not been checked yet."),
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
  "Workspace preparation cancelled": msg("Workspace preparation canceled"),
  "Workspace preparation failed": msg("Workspace preparation failed"),
  "Workspace ready": msg("Workspace ready"),
  "Provider handoff": msg("Provider handoff"),
  "Imported context": msg("Imported context"),
  "Resumed thread": msg("Resumed thread"),
  "Interrupt requested": msg("Interrupt requested"),
  Interrupted: msg("Interrupted"),
  "Stopped to apply /goal": msg("Stopped to apply /goal"),
  "Stopped to send a new message": msg("Stopped to send a new message"),
  "Cancelled because the server restarted before the provider work completed.": msg(
    "Canceled because the server restarted before the agent finished.",
  ),
  "Cancelled because the server shut down before the provider work completed.": msg(
    "Canceled because the server shut down before the agent finished.",
  ),
  "The agent runtime exited and stopped background work": msg(
    "The agent process exited and stopped background work",
  ),
  "z3code restarted and stopped background work": msg(
    "z3code restarted and stopped background work",
  ),
  "z3code restarted and resumed this turn": msg("z3code restarted and resumed this turn"),
  "Configure a local ACP executable before starting a thread.": msg(
    "Choose a local ACP program before you start a thread.",
  ),
  "Local ACP executable is not available on this environment's PATH.": msg(
    "The local ACP program was not found on the workstation's PATH.",
  ),
  "Antigravity could not complete its local health check.": msg("Couldn't check Antigravity."),
  "Antigravity ACP runtime is not installed or its executable could not be found.": msg(
    "Antigravity is not installed, or its program could not be found.",
  ),
  "macOS is blocking the OpenCode binary (quarantine). Run `xattr -d com.apple.quarantine $(which opencode)` to fix this.":
    msg(
      "macOS is blocking OpenCode (quarantine). Run `xattr -d com.apple.quarantine $(which opencode)` to fix this.",
    ),
  "macOS killed the OpenCode process due to an invalid code signature. The binary may be corrupted. Try reinstalling OpenCode.":
    msg(
      "macOS stopped OpenCode because its code signature is not valid. The program may be damaged. Try installing OpenCode again.",
    ),
  "z3code could not determine the Pi version. Update Pi, then refresh its status.": msg(
    "Couldn't read the Pi version. Update Pi, then refresh its status.",
  ),
  "The legacy Grok Build ACP integration was retired. You can read existing threads and start new work with Grok Build.":
    msg(
      "The old Grok Build ACP integration is gone. You can still read its threads. Start new work with Grok Build.",
    ),
};

export function serverTextLabel(text: string, resolve: M = mFallback): string {
  const label = SERVER_TEXT_LABELS[text];
  return label === undefined ? text : resolve(label);
}

// A side chat is saved under this title until its first message names it.
const NEW_SIDE_CHAT_TITLE = "Side chat";

export function sideChatTitle(title: string, resolve: M = mFallback): string {
  return title === NEW_SIDE_CHAT_TITLE ? resolve(msg("Side chat")) : title;
}

// An agent names its own model options. These are the names the server gives the common ones.
const MODEL_OPTION_LABELS: Readonly<Record<string, string | Msg>> = {
  Default: msg({ context: "model option value" })`Default`,
  On: msg({ context: "model option value" })`On`,
  Off: msg({ context: "model option value" })`Off`,
  Unknown: msg({ context: "model option value" })`Unknown`,
  None: msg({ context: "reasoning level" })`None`,
  Minimal: msg({ context: "reasoning level" })`Minimal`,
  Low: msg({ context: "reasoning level" })`Low`,
  Medium: msg({ context: "reasoning level" })`Medium`,
  High: msg({ context: "reasoning level" })`High`,
  "Extra High": msg({ context: "reasoning level" })`Extra high`,
  Max: msg({ context: "reasoning level" })`Max`,
  Fast: msg({ context: "speed tier" })`Fast`,
  Standard: msg({ context: "speed tier" })`Standard`,
  Reasoning: msg({ context: "model option name" })`Reasoning`,
  Thinking: msg({ context: "model option name" })`Thinking`,
  Agent: msg({ context: "model option name" })`Agent`,
  Mode: msg({ context: "model option name" })`Mode`,
  "Service Tier": msg({ context: "model option name" })`Speed`,
  "Fast Mode": msg({ context: "model option name" })`Fast mode`,
};

export function modelOptionLabel(label: string, resolve: M = mFallback): string {
  const known = MODEL_OPTION_LABELS[label];
  return known === undefined ? label : resolve(known);
}

const PROVIDER_STATUS_SENTENCES: ReadonlyArray<
  readonly [RegExp, (...parts: ReadonlyArray<string>) => Marked]
> = [
  [
    /^(.+) is not signed in\. Run (`[^`]+`)(?: in a terminal on this workstation, then try again)?\.$/,
    (program = "", command = "") =>
      msg`${{ program }} is not signed in. Run ${{ command }} in a terminal on this workstation, then try again.`,
  ],
  [
    /^(.+) is not signed in\. Run (`[^`]+`) with (\w+) set to (".+")\.$/,
    (program = "", command = "", variable = "", folder = "") =>
      msg`${{ program }} is not signed in. Run ${{ command }} in a terminal on this workstation with ${{ variable }} set to ${{ folder }}, then try again.`,
  ],
  [
    /^(.+) is disabled in z3code settings\.$/,
    (provider = "") => msg`${{ provider }} is disabled in z3code settings.`,
  ],
  [
    /^(?!This )(?:The )?(.+?)(?: provider status)? has not been checked (?:in this session )?yet\.$/,
    (provider = "") => msg`${{ provider }} has not been checked yet.`,
  ],
  [
    /^(.+) is installed but failed to run\.$/,
    (program = "") => msg`${{ program }} is installed but failed to run.`,
  ],
  [
    /^(.+) is installed but failed to run\. Timed out while running command\.$/,
    (program = "") => msg`${{ program }} is installed but did not answer in time.`,
  ],
  [/^(.+) was not found on PATH\.$/, (program = "") => msg`${{ program }} was not found on PATH.`],
  [
    /^(.+) is not installed or not on PATH\.$/,
    (program = "") => msg`${{ program }} is not installed or not on PATH.`,
  ],
  [
    /^Failed to execute (.+) health check\.$/,
    (program = "") => msg`Couldn't check ${{ program }}.`,
  ],
  [
    /^(.+) did not complete its version check\.$/,
    (program = "") => msg`${{ program }} did not complete its version check.`,
  ],
  [
    /^Could not start (.+)\. Check the configured binary path\.$/,
    (program = "") => msg`Couldn't start ${{ program }}. Check the configured binary path.`,
  ],
  [
    /^(.+) is not installed or not on PATH\. Install with (`[^`]+`)\.$/,
    (program = "", command = "") =>
      msg`${{ program }} is not installed or not on PATH. Install it with ${{ command }}.`,
  ],
  [
    /^(.+) is installed but timed out while running (`[^`]+`)\.$/,
    (program = "", command = "") =>
      msg`${{ program }} is installed but did not answer ${{ command }} in time.`,
  ],
  [
    /^Connect with (.+) to use Antigravity and load models\.$/,
    (method = "") => msg`Connect with ${{ method }} to use Antigravity and load its models.`,
  ],
  [
    /^Antigravity did not respond to its local health check within ([\d.]+) seconds\.$/,
    (seconds = "") => msg`Antigravity did not answer within ${{ seconds }} seconds.`,
  ],
  [
    /^Could not inspect ACP Registry agent: ([\s\S]+)$/,
    (detail = "") => msg`Couldn't check the ACP agent: ${{ detail }}`,
  ],
  [
    /^Failed to execute OpenCode CLI health check: ([\s\S]+)$/,
    (detail = "") => msg`Couldn't check OpenCode: ${{ detail }}`,
  ],
  [
    /^Failed to load OpenCode provider inventory: ([\s\S]+)$/,
    (detail = "") => msg`Couldn't load the models of OpenCode: ${{ detail }}`,
  ],
  [
    /^Driver '(.+)' is not registered in this build\.$/,
    (driver = "") => msg`This version of z3code does not support ${{ driver }}.`,
  ],
  [
    /^Invalid config for instance '(.+?)': ([\s\S]+)$/,
    (instance = "", detail = "") =>
      msg`The settings of ${{ instance }} are not valid: ${{ detail }}`,
  ],
  [
    /^Driver '(.+?)' failed to create instance: ([\s\S]+)$/,
    (driver = "", detail = "") => msg`Couldn't start ${{ driver }}: ${{ detail }}`,
  ],
];

/** The server's fixed sentence about a provider. Any other text is the provider's own. */
export function providerStatusText(message: string, resolve: M = mFallback): string {
  for (const [pattern, sentence] of PROVIDER_STATUS_SENTENCES) {
    const match = pattern.exec(message);
    if (match !== null) return resolve(sentence(...match.slice(1)));
  }
  const failure = knownServerText(message);
  return failure === undefined
    ? serverTextLabel(message, resolve)
    : resolveMarkedText(failure, resolve);
}

const COMPATIBILITY_PROBLEMS: Readonly<
  Partial<Record<ServerProviderCompatibilityAdvisory["status"], Marked>>
> = {
  broken: msg("This version does not work with this release of z3code."),
  unsupported: msg("This version is outside the range this release of z3code supports."),
  graceful: msg("Some things may not work with this version in this release of z3code."),
};

/** What is wrong with a provider's version and which one to use, or null when it is fine. */
export function providerCompatibilityText(
  advisory: ServerProviderCompatibilityAdvisory | undefined,
  resolve: M = mFallback,
): string | null {
  const problem = advisory && COMPATIBILITY_PROBLEMS[advisory.status];
  if (problem === undefined) return null;
  const version = advisory?.recommendedVersion ?? advisory?.recommendedRange;
  return resolveMarkedText(version ? [problem, msg`Use ${{ version }}.`] : [problem], resolve);
}

const RESUME_QUESTION_LABELS: Readonly<Record<string, string>> = {
  "Resume session": msg("Resume session"),
  "Compact and continue": msg("Compact and continue"),
  "Resume with a summary and use fewer tokens.": msg("Resume with a summary and use fewer tokens."),
  "Keep full history": msg("Keep full history"),
  "Resume without changing the conversation.": msg("Resume without changing the conversation."),
  "Don't ask again": msg("Don't ask again"),
  "Keep full history and skip future resume prompts.": msg(
    "Keep full history and skip future resume prompts.",
  ),
};

/** Shows the server's own resume question in the reader's language; an agent's question stays as asked. */
export function questionText(
  question: string,
  resolve: M = mFallback,
): { readonly question: string; readonly label: (text: string) => string } {
  const resume = parseClaudeResumeCompactionQuestion(question);
  if (resume === null) return { question, label: (text) => text };
  return {
    question: resolve(
      msg`This session is ${{ age: formatDuration(resume.ageMinutes * 60_000, resolve) }} old and uses ${{ tokens: resume.tokens }} tokens. Compact it before continuing?`,
    ),
    label: (text) => {
      const label = RESUME_QUESTION_LABELS[text];
      return label === undefined ? text : resolve(label);
    },
  };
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
