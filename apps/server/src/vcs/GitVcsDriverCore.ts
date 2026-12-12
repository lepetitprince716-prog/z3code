// @effect-diagnostics nodeBuiltinImport:off - the index swap holds Git's lock, so it runs synchronously
import * as NodeFS from "node:fs";

import * as Cache from "effect/Cache";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Data from "effect/Data";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as Exit from "effect/Exit";
import * as FiberMap from "effect/FiberMap";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import {
  GitCommandError,
  type GitCommandFailureReason,
  LEGACY_PROJECT_FILE_NAME,
  T3_PROJECT_FILE_NAME,
  trimAsciiWhitespace,
  type VcsCreateWorktreeInput,
  type VcsRef,
} from "@t3tools/contracts";
import { createLegacyTextEncodingDetector } from "@t3tools/shared/filePreview";
import { dedupeRemoteBranchesWithLocalMatches, refSearchMatches } from "@t3tools/shared/git";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveSpawnCommand, runsGitWithoutConsole } from "@t3tools/shared/shell";
import { parseT3ProjectFile } from "@t3tools/shared/t3ProjectFile";
import { gitCommandDuration, gitCommandsTotal, withMetrics } from "../observability/Metrics.ts";
import { branchNameFromHeadRef } from "./gitRefs.ts";
import * as GitVcsDriver from "./GitVcsDriver.ts";
import { removeEmptyDirectory, type RemoveEmptyDirectoryError } from "./removeEmptyDirectory.ts";
import { CHECKPOINT_REFS_PREFIX } from "./VcsDriver.ts";
import {
  gitConfigEnv,
  serverGitConfigEnv,
  unsetInheritedRepositoryEnv,
  WORKSPACE_GIT_HARDENED_CONFIG_ARGS,
} from "./VcsProcess.ts";
import { makeWorktreeCheckoutCache } from "./worktreeCheckoutCache.ts";
import { removeLinkedWorktree, WORKTREE_REMOVE_TIMEOUT_MS } from "./worktreeRemoval.ts";
import { resolveWorktreesDirectory } from "../worktreesDirectory.ts";
import {
  parseRemoteNames,
  parseRemoteNamesInGitOrder,
  parseRemoteRefWithRemoteNames,
} from "../git/remoteRefs.ts";
import * as ServerConfig from "../config.ts";
import { isThinWorkspace } from "../workspace/ThinWorkspace.ts";

const CHECKPOINT_REFS_PREFIX_SLASH = `${CHECKPOINT_REFS_PREFIX}/`;

function filterPrivateCheckpointRefs(stdout: string): string {
  if (!stdout.includes(CHECKPOINT_REFS_PREFIX_SLASH)) {
    return stdout;
  }
  const hasTrailingNewline = stdout.endsWith("\n");
  const lines = (hasTrailingNewline ? stdout.slice(0, -1) : stdout).split("\n");
  const kept: Array<string> = [];
  for (const line of lines) {
    const spaceIndex = line.indexOf(" ");
    if (spaceIndex !== -1 && line.slice(spaceIndex + 1).startsWith(CHECKPOINT_REFS_PREFIX_SLASH)) {
      continue;
    }
    kept.push(line);
  }
  if (kept.length === 0) {
    return "";
  }
  return hasTrailingNewline ? `${kept.join("\n")}\n` : kept.join("\n");
}

const DEFAULT_TIMEOUT_MS = 30_000;
/** z3code's record of the branch, named as on the host, that a branch was cut from. */
const branchBaseConfigKey = (branch: string) => `branch.${branch}.z3code-merge-base`;
/**
 * Where z3code kept that record before it had a key of its own, for every host alike: the GitHub
 * CLI's key, which branches cut before then still carry instead.
 */
const legacyBranchBaseConfigKey = (branch: string) => `branch.${branch}.gh-merge-base`;
const gitProcesses = Semaphore.makeUnsafe(8);
const backgroundGitProcesses = Semaphore.makeUnsafe(2);
const WORKTREE_INDEX_REFRESH_TIMEOUT_MS = Duration.toMillis(Duration.minutes(5));
const DEFAULT_MAX_OUTPUT_BYTES = 1_000_000;
const REF_SNAPSHOT_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const REVIEW_METADATA_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const REPOSITORY_PATHS_CACHE_CAPACITY = 2_048;
const REPOSITORY_PATHS_CACHE_TTL = Duration.minutes(10);
const REPOSITORY_PATHS_REFRESH_COALESCE_TTL = Duration.seconds(5);
const NON_REPOSITORY_PATHS_CACHE_TTL = Duration.seconds(1);
const LIST_REFS_SNAPSHOT_CACHE_CAPACITY = 64;
const LIST_REFS_SNAPSHOT_CACHE_TTL = Duration.minutes(2);
const LIST_REFS_REFRESH_COALESCE_TTL = Duration.seconds(5);
const LIST_REFS_REFRESH_FAILURE_COOLDOWN = Duration.seconds(30);
const STATUS_DEFAULT_BRANCH_CACHE_TTL = Duration.minutes(5);
const STATUS_ORIGIN_EXISTS_CACHE_TTL = Duration.minutes(5);
const BASE_BRANCH_CACHE_TTL = Duration.minutes(5);
const DEFAULT_BASE_BRANCH_CANDIDATES = ["main", "master"] as const;
const GIT_LIST_BRANCHES_DEFAULT_LIMIT = 100;
const NON_REPOSITORY_STATUS_DETAILS = Object.freeze<GitVcsDriver.GitStatusDetails>({
  isRepo: false,
  hasOriginRemote: false,
  isDefaultBranch: false,
  branch: null,
  upstreamRef: null,
  hasWorkingTreeChanges: false,
  workingTree: { files: [], insertions: 0, deletions: 0 },
  hasUpstream: false,
  aheadCount: 0,
  behindCount: 0,
  aheadOfDefaultCount: 0,
});
const NON_REPOSITORY_REMOTE_STATUS_DETAILS = Object.freeze<GitVcsDriver.GitRemoteStatusDetails>({
  isRepo: false,
  hasPrimaryRemote: false,
  defaultBranch: null,
  isDefaultBranch: false,
  branch: null,
  upstreamRef: null,
  hasUpstream: false,
  aheadCount: 0,
  behindCount: 0,
  aheadOfDefaultCount: 0,
});

class BaseBranchCacheKey extends Data.Class<{
  cwd: string;
  refName: string;
  allowRemoteOfCurrent: boolean;
}> {}

class GitRefsSnapshotCacheKey extends Data.Class<{
  gitCommonDir: string;
  epoch: number;
}> {}

class GitRefsRefreshCacheKey extends Data.Class<{
  gitCommonDir: string;
  generation: number;
}> {}

interface GitRepositoryPaths {
  readonly gitCommonDir: string;
  readonly worktreeRoot: string | null;
  readonly isAtRepositoryRoot: boolean | undefined;
}

interface GitRefsSnapshot {
  readonly defaultBranch: string | null;
  readonly localBranches: ReadonlyArray<VcsRef>;
  readonly remoteBranches: ReadonlyArray<VcsRef>;
  readonly hasPrimaryRemote: boolean;
  readonly worktreeStamp: string | null;
}

interface ExecuteGitOptions {
  stdin?: string | Uint8Array | undefined;
  timeoutMs?: number | null | undefined;
  allowNonZeroExit?: boolean | undefined;
  fallbackErrorDetail?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  maxOutputBytes?: number | undefined;
  appendTruncationMarker?: boolean | undefined;
  keepLineCallbacksAfterTruncation?: boolean | undefined;
  progress?: GitVcsDriver.ExecuteGitProgress | undefined;
  writesSharedConfig?: boolean | undefined;
}

function parseBranchAb(value: string): { ahead: number; behind: number } {
  const match = value.match(/^\+(\d+)\s+-(\d+)$/);
  if (!match) return { ahead: 0, behind: 0 };
  return {
    ahead: Number(match[1] ?? "0"),
    behind: Number(match[2] ?? "0"),
  };
}

function parseWorkingTreeNumstat(stdout: string) {
  const fields = stdout.split("\0");
  const files: Array<{ path: string; additions: number; deletions: number }> = [];
  for (let index = 0; index < fields.length; index++) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(fields[index]!);
    if (!match) continue;
    // With -z, renames put the old and new paths after an empty path field.
    const filePath = match[3] === "" ? fields[(index += 2)]! : match[3]!;
    files.push({
      path: filePath,
      additions: match[1] === "-" ? 0 : Number(match[1]),
      deletions: match[2] === "-" ? 0 : Number(match[2]),
    });
  }
  return files;
}

const PORCELAIN_V2_FIELDS_BEFORE_PATH: Record<string, number> = {
  "1": 8,
  "2": 9,
  u: 10,
  "?": 1,
  "!": 1,
};

function parsePorcelainPath(record: string): string | null {
  const fieldsBeforePath = PORCELAIN_V2_FIELDS_BEFORE_PATH[record[0] ?? ""];
  if (fieldsBeforePath === undefined) return null;
  const filePath = record.split(" ").slice(fieldsBeforePath).join(" ");
  return filePath.length > 0 ? filePath : null;
}

function filterBranchesForListQuery(
  refs: ReadonlyArray<VcsRef>,
  query?: string,
): ReadonlyArray<VcsRef> {
  if (!query) {
    return refs;
  }

  return refs.filter((refName) => refSearchMatches(refName.name, query));
}

function paginateBranches(input: {
  refs: ReadonlyArray<VcsRef>;
  cursor?: number | undefined;
  limit?: number | undefined;
}): {
  refs: ReadonlyArray<VcsRef>;
  nextCursor: number | null;
  totalCount: number;
} {
  const cursor = input.cursor ?? 0;
  const limit = input.limit ?? GIT_LIST_BRANCHES_DEFAULT_LIMIT;
  const totalCount = input.refs.length;
  const refs = input.refs.slice(cursor, cursor + limit);
  const nextCursor = cursor + refs.length < totalCount ? cursor + refs.length : null;

  return {
    refs,
    nextCursor,
    totalCount,
  };
}

function parseWorktreeBranchPaths(stdout: string): ReadonlyMap<string, string> {
  const worktreePaths = new Map<string, string>();
  let currentPath: string | null = null;
  let currentBranch: string | null = null;
  let currentPrunable = false;

  const flush = () => {
    if (currentPath !== null && currentBranch !== null && !currentPrunable) {
      worktreePaths.set(currentBranch, currentPath);
    }
    currentPath = null;
    currentBranch = null;
    currentPrunable = false;
  };

  for (const field of stdout.split("\0")) {
    if (field === "") {
      flush();
    } else if (field.startsWith("worktree ")) {
      currentPath = field.slice("worktree ".length);
    } else if (field.startsWith("branch refs/heads/")) {
      currentBranch = field.slice("branch refs/heads/".length);
    } else if (field === "prunable" || field.startsWith("prunable ")) {
      currentPrunable = true;
    }
  }
  flush();

  return worktreePaths;
}

function splitNullSeparatedPaths(input: string, truncated: boolean): string[] {
  const parts = input.split("\0");
  if (parts.length === 0) return [];

  if (truncated && parts[parts.length - 1]?.length) {
    parts.pop();
  }

  return parts.filter((value) => value.length > 0);
}

export function splitNullSeparatedGitStdoutPaths(
  result: Pick<GitVcsDriver.ExecuteGitResult, "stdout" | "stdoutTruncated">,
): string[] {
  return splitNullSeparatedPaths(result.stdout, result.stdoutTruncated);
}

// Checkout/worktree add parse leading dashes as options; pre-2.44 Git cannot guard with --end-of-options.
// A lone - still means previous checkout.
const refuseOptionLikeRefName = (operation: string, cwd: string, refName: string | undefined) =>
  refName !== undefined && refName !== "-" && refName.startsWith("-")
    ? Effect.fail(
        new GitCommandError({
          operation,
          command: "git",
          cwd,
          detail: "Ref names cannot start with '-'.",
        }),
      )
    : Effect.void;

function parseUpstreamRefWithRemoteNames(
  upstreamRef: string,
  remoteNames: ReadonlyArray<string>,
): { upstreamRef: string; remoteName: string; branchName: string } | null {
  const parsed = parseRemoteRefWithRemoteNames(upstreamRef, remoteNames);
  if (!parsed) {
    return null;
  }

  return {
    upstreamRef,
    remoteName: parsed.remoteName,
    branchName: parsed.branchName,
  };
}

function parseUpstreamRefByFirstSeparator(
  upstreamRef: string,
): { upstreamRef: string; remoteName: string; branchName: string } | null {
  const separatorIndex = upstreamRef.indexOf("/");
  if (separatorIndex <= 0 || separatorIndex === upstreamRef.length - 1) {
    return null;
  }

  const remoteName = upstreamRef.slice(0, separatorIndex);
  const branchName = upstreamRef.slice(separatorIndex + 1);
  if (remoteName.length === 0 || branchName.length === 0) {
    return null;
  }

  return {
    upstreamRef,
    remoteName,
    branchName,
  };
}

function parseTrackingBranchByUpstreamRef(stdout: string, upstreamRef: string): string | null {
  for (const line of stdout.split("\n")) {
    const trimmedLine = trimAsciiWhitespace(line);
    if (trimmedLine.length === 0) {
      continue;
    }
    const [branchNameRaw, upstreamBranchRaw = ""] = trimmedLine.split("\t");
    const branchName = branchNameRaw ?? "";
    const candidateUpstreamRef = upstreamBranchRaw;
    if (branchName.length === 0 || candidateUpstreamRef.length === 0) {
      continue;
    }
    if (candidateUpstreamRef === upstreamRef) {
      return branchName;
    }
  }

  return null;
}

function deriveLocalBranchNameFromRemoteRef(branchName: string): string | null {
  const separatorIndex = branchName.indexOf("/");
  if (separatorIndex <= 0 || separatorIndex === branchName.length - 1) {
    return null;
  }
  const localBranch = branchName.slice(separatorIndex + 1);
  return localBranch.length > 0 ? localBranch : null;
}

function gitCommandContext(
  input: Pick<GitVcsDriver.ExecuteGitInput, "operation" | "cwd" | "args">,
) {
  return {
    operation: input.operation,
    command: "git",
    cwd: input.cwd,
    argumentCount: input.args.length,
  } as const;
}

// Stderr can echo credentials from argv/URLs; classify fixed patterns without exposing matched text.
const GIT_FAILURE_REASON_PATTERNS: ReadonlyArray<readonly [RegExp, GitCommandFailureReason]> = [
  [/would clobber existing tag/i, "tag_would_be_clobbered"],
  [/is already (?:used by worktree at|checked out at)/i, "branch_checked_out_in_worktree"],
  [/a branch named .+ already exists/i, "branch_already_exists"],
  // A ref cannot nest under an existing ref, nor contain one.
  [/'refs\/[^'\n]+' exists; cannot create 'refs\//i, "ref_name_conflict"],
  // The same prefix also reports permission errors, which retrying cannot fix.
  [/could not lock config file .+: File exists/i, "config_locked"],
  [
    /(?:authentication failed|could not read Username|could not read Password|permission denied \([a-z-]+(?:,[a-z-]+)*\)|permission denied, please try again)/i,
    "authentication_failed",
  ],
  [/host key verification failed/i, "host_key_unverified"],
  [
    /(?:could not read from remote repository|does not appear to be a git repository|repository .+ not found)/i,
    "remote_unreachable",
  ],
  // Unquoted already-exists errors also describe ref/tag collisions; require quoted paths.
  [/fatal: '[^']+' already exists|destination path .+ already exists/i, "path_already_exists"],
  // Ambiguous revision/path and pathspec failures can name files, so omit them.
  // Anchor to a diagnostic line to avoid matching quoted paths in other errors.
  [
    /^fatal: (?:invalid reference: |not a valid object name|needed a single revision|bad revision |'.+' is not a commit and a branch '.+' cannot be created from it)/im,
    "ref_not_found",
  ],
  // `[remote rejected]` is only printed for a push. The remote's explanation
  // follows in parentheses; it is server text, so it is never quoted.
  [/^[ \t]*![ \t]+\[remote rejected\]/im, "push_rejected_by_remote"],
  // A fetch into a diverged local branch prints the same `[rejected]` line, but
  // only a push goes on to report "failed to push some refs".
  [
    /^[ \t]*![ \t]+\[rejected\][^\n]*\((?:non-fast-forward|fetch first)\)[\s\S]*^error: failed to push some refs/im,
    "push_rejected_non_fast_forward",
  ],
];

// Reasons the user can act on get a sentence in place of the generic detail.
const GIT_FAILURE_REASON_DETAILS: Partial<Record<GitCommandFailureReason, string>> = {
  push_rejected_by_remote:
    "The remote rejected the push. Push this branch from a terminal to see the server's message.",
  push_rejected_non_fast_forward:
    "The remote has commits this branch doesn't have. Pull or rebase, then push again.",
  config_locked:
    "Another Git process kept the repository's config locked. Wait for it to finish, then retry.",
};

function gitFailureDetail(reason: GitCommandFailureReason | null): string {
  return (
    (reason === null ? undefined : GIT_FAILURE_REASON_DETAILS[reason]) ??
    "Git command exited with a non-zero status."
  );
}

// Existing non-commit objects share the missing-ref fatal diagnostic; Git
// distinguishes them with a separate error line.
const GIT_NOT_A_COMMIT_PATTERN = /^error: .+(?:, not a commit|expected commit type)/im;

// Trust only Git's diagnostic prefixes: local hooks can write indistinguishable text.
// Exclude `remote:` too, since it prefixes remote hook output as well as server diagnostics.
const GIT_DIAGNOSTIC_LINE_PATTERN = /^(?:fatal|error):|^!\s|^\s+!\s/;
// SSH credential refusals are unprefixed; Git's later generic error would otherwise misclassify them as unreachable.
const SSH_TRANSPORT_REFUSAL_PATTERN =
  /Permission denied \((?:publickey|password|keyboard-interactive)|Permission denied, please try again|Host key verification failed/i;

function classifyGitFailure(stderr: string): GitCommandFailureReason | null {
  const diagnostics = stderr
    .split(/\r?\n/)
    .filter(
      (line) =>
        GIT_DIAGNOSTIC_LINE_PATTERN.test(line) ||
        (!/^remote:/.test(line) && SSH_TRANSPORT_REFUSAL_PATTERN.test(line)),
    )
    .join("\n");
  if (diagnostics.length === 0) return null;
  if (isNonRepositoryGitStderr(diagnostics)) return "not_a_repository";
  for (const [pattern, reason] of GIT_FAILURE_REASON_PATTERNS) {
    if (!pattern.test(diagnostics)) continue;
    if (reason === "ref_not_found" && GIT_NOT_A_COMMIT_PATTERN.test(diagnostics)) continue;
    return reason;
  }
  return null;
}

function parseDefaultBranchFromRemoteHeadRef(value: string, remoteName: string): string | null {
  const trimmed = trimAsciiWhitespace(value);
  const prefix = `refs/remotes/${remoteName}/`;
  if (!trimmed.startsWith(prefix)) {
    return null;
  }
  const refName = trimmed.slice(prefix.length);
  return refName.length > 0 && refName !== "HEAD" ? refName : null;
}

function isMissingGitCwdError(error: GitCommandError): boolean {
  if (!(error.cause instanceof PlatformError.PlatformError)) {
    return false;
  }

  const reason = error.cause.reason;
  if (reason._tag === "NotFound") {
    return reason.pathOrDescriptor === error.cwd;
  }

  return (
    reason._tag === "BadResource" &&
    reason.pathOrDescriptor === error.cwd &&
    typeof reason.cause === "object" &&
    reason.cause !== null &&
    "code" in reason.cause &&
    reason.cause.code === "ENOTDIR"
  );
}

// Git 2.56+ reports a `.git` gitfile pointing nowhere as "gitfile does not point to a valid
// repository"; older releases said "not a git repository". Both mean the cwd is not a repository.
const NON_REPOSITORY_STDERR_PHRASES = [
  "not a git repository",
  "gitfile does not point to a valid repository",
] as const;

export function isNonRepositoryGitStderr(stderr: string): boolean {
  const normalized = stderr.toLowerCase();
  return NON_REPOSITORY_STDERR_PHRASES.some((phrase) => normalized.includes(phrase));
}
const UNTRACKED_FILES_SHOWN_CONFIG_VALUES = new Set(["normal", "all", "true", "yes", "on", "1"]);
function untrackedFilesHiddenByConfig(value: string | null): boolean {
  return value !== null && !UNTRACKED_FILES_SHOWN_CONFIG_VALUES.has(value.toLowerCase());
}
function isUnbornHeadStderr(stderr: string): boolean {
  const normalized = stderr.toLowerCase();
  return (
    normalized.includes("bad revision 'head'") ||
    (normalized.includes("unknown revision") && normalized.includes("path not in the working tree"))
  );
}

// Git reports missing worktree registrations and registered-but-deleted paths differently.
function isMissingWorktreeStderr(stderr: string): boolean {
  const normalized = stderr.toLowerCase();
  return (
    normalized.includes("is not a working tree") ||
    normalized.includes("cannot remove working tree")
  );
}

// Checkout stderr lists the blocking file paths, so only this fixed diagnosis
// may replace the generic failure message.
const CHECKOUT_LOCAL_CHANGES_PATTERN =
  /^error: Your local changes to the following files would be overwritten by checkout:/m;

function checkoutFailureDetail(stderr: string): string {
  return CHECKOUT_LOCAL_CHANGES_PATTERN.test(stderr)
    ? "Your local changes would be overwritten by switching branches. Commit, stash, or discard them, then switch again."
    : "git checkout failed";
}

const GIT_CHECKOUT_PROGRESS_LINE = /Updating files:\s+(\d+)%\s+\((\d+)\/(\d+)\)/;

function parseGitCheckoutProgressLine(
  line: string,
): { percent: number; completed: number; total: number } | null {
  const match = GIT_CHECKOUT_PROGRESS_LINE.exec(line);
  if (!match) return null;
  const percent = Number(match[1]);
  const completed = Number(match[2]);
  const total = Number(match[3]);
  if (!Number.isFinite(percent) || !Number.isFinite(completed) || !Number.isFinite(total)) {
    return null;
  }
  return { percent: Math.max(0, Math.min(100, percent)), completed, total };
}

const OUTPUT_LINE_SEPARATOR = /\r\n|\r|\n/;

const strictUtf8Decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const lenientUtf8Decoder = new TextDecoder("utf-8", { ignoreBOM: true });
const gb18030Decoder = new TextDecoder("gb18030", { ignoreBOM: true });

// A byte cap can cut the last UTF-8 character; that tail is not evidence of another encoding.
const decodeStrictUtf8 = (bytes: Uint8Array, truncated: boolean): string => {
  if (!truncated) return strictUtf8Decoder.decode(bytes);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const text = decoder.decode(bytes, { stream: true });
  try {
    return text + decoder.decode();
  } catch {
    return `${text}\uFFFD`;
  }
};

const decodeUtf8OrLegacy = (
  bytes: Uint8Array,
  truncated: boolean,
  legacy: "gb18030" | "euc-kr",
): string => {
  try {
    return decodeStrictUtf8(bytes, truncated);
  } catch {
    const fallback =
      legacy === "euc-kr"
        ? new TextDecoder("euc-kr", { ignoreBOM: true }).decode(bytes)
        : gb18030Decoder.decode(bytes);
    return fallback.includes("\uFFFD") ? lenientUtf8Decoder.decode(bytes) : fallback;
  }
};

const DIFF_FILE_HEADER = Buffer.from("diff --git ");
const startsWithDiffFileHeader = (line: Uint8Array): boolean =>
  DIFF_FILE_HEADER.equals(line.subarray(0, DIFF_FILE_HEADER.length));

// Git emits file bytes as stored; without a working-tree-encoding attribute, GBK/GB18030
// sources are not UTF-8. Decode per LF line or NUL record (`-z` output) so one such file or
// path does not garble UTF-8 neighbours.
const decodeGitText = (bytes: Uint8Array, truncated = false): string => {
  try {
    return decodeStrictUtf8(bytes, truncated);
  } catch {
    // Nearly every CP949 byte pair is valid GB18030 too, and one short line rarely tells them
    // apart, so the lines of one file (or diff file section) share one guess. A NUL record is
    // one path and keeps its own guess.
    const groups: Array<Array<Uint8Array>> = [];
    let group: Array<Uint8Array> = [];
    let start = 0;
    while (start < bytes.length) {
      let end = start;
      while (end < bytes.length && bytes[end] !== 0x0a && bytes[end] !== 0x00) end += 1;
      end = Math.min(end + 1, bytes.length);
      const line = bytes.subarray(start, end);
      if (group.length > 0 && startsWithDiffFileHeader(line)) {
        groups.push(group);
        group = [];
      }
      group.push(line);
      if (bytes[end - 1] === 0x00) {
        groups.push(group);
        group = [];
      }
      start = end;
    }
    if (group.length > 0) groups.push(group);
    let text = "";
    for (const [groupIndex, lines] of groups.entries()) {
      const isTruncated = (index: number) =>
        truncated && groupIndex === groups.length - 1 && index === lines.length - 1;
      // The old and new file versions in a diff section may use different encodings.
      const isDiff = startsWithDiffFileHeader(lines[0]!);
      const sideOf = (line: Uint8Array) =>
        !isDiff ? "any" : line[0] === 0x2d ? "old" : line[0] === 0x2b ? "new" : "any";
      const detectors = {
        any: createLegacyTextEncodingDetector(),
        old: createLegacyTextEncodingDetector(),
        new: createLegacyTextEncodingDetector(),
      };
      for (const [index, line] of lines.entries()) {
        try {
          decodeStrictUtf8(line, isTruncated(index));
        } catch {
          const side = sideOf(line);
          if (side !== "new") detectors.old.push(line);
          if (side !== "old") detectors.new.push(line);
          detectors.any.push(line);
        }
      }
      const legacy = {
        any: detectors.any.encoding(),
        old: detectors.old.encoding(),
        new: detectors.new.encoding(),
      };
      for (const [index, line] of lines.entries())
        text += decodeUtf8OrLegacy(line, isTruncated(index), legacy[sideOf(line)]);
    }
    return text;
  }
};

const collectOutput = Effect.fnUntraced(function* (
  input: Pick<GitVcsDriver.ExecuteGitInput, "operation" | "cwd" | "args">,
  stream: Stream.Stream<Uint8Array, PlatformError.PlatformError>,
  maxOutputBytes: number,
  appendTruncationMarker: boolean,
  onLine: ((line: string) => Effect.Effect<void, never>) | undefined,
  keepLineCallbacksAfterTruncation = false,
): Effect.fn.Return<{ readonly text: string; readonly truncated: boolean }, GitCommandError> {
  const lineDecoder = keepLineCallbacksAfterTruncation && onLine ? new TextDecoder() : null;
  const lineStreamDecoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const chunks: Array<Uint8Array> = [];
  let bytes = 0;
  let lineBuffer = "";
  let truncated = false;
  // Bound newline-free output; oversized lines are not useful to callbacks.
  const maxPendingLineBytes = 64 * 1024;

  // Git redraws progress with bare CR; treat it as a line break.
  const emitCompleteLines = Effect.fnUntraced(function* (flush: boolean) {
    let separator = OUTPUT_LINE_SEPARATOR.exec(lineBuffer);
    while (separator) {
      const line = lineBuffer.slice(0, separator.index);
      lineBuffer = lineBuffer.slice(separator.index + separator[0].length);
      if (line.length > 0 && onLine) {
        yield* onLine(line);
      }
      separator = OUTPUT_LINE_SEPARATOR.exec(lineBuffer);
    }

    if (flush) {
      const trailing = lineBuffer;
      lineBuffer = "";
      if (trailing.length > 0 && onLine) {
        yield* onLine(trailing);
      }
    }
  });

  const processChunk = Effect.fnUntraced(function* (chunk: Uint8Array) {
    if (appendTruncationMarker && truncated) {
      if (lineDecoder) {
        lineBuffer += lineDecoder.decode(chunk, { stream: true });
        yield* emitCompleteLines(false);
        if (lineBuffer.length > maxPendingLineBytes) lineBuffer = "";
      }
      return;
    }
    const nextBytes = bytes + chunk.byteLength;
    if (!appendTruncationMarker && nextBytes > maxOutputBytes) {
      return yield* new GitCommandError({
        ...gitCommandContext(input),
        detail: `Git output exceeded ${maxOutputBytes} bytes and was truncated.`,
        outputLength: nextBytes,
      });
    }

    const chunkToDecode =
      appendTruncationMarker && nextBytes > maxOutputBytes
        ? chunk.subarray(0, Math.max(0, maxOutputBytes - bytes))
        : chunk;
    bytes += chunkToDecode.byteLength;
    truncated = appendTruncationMarker && nextBytes > maxOutputBytes;

    chunks.push(chunkToDecode);
    if (onLine) {
      lineBuffer += lineDecoder
        ? lineDecoder.decode(chunk, { stream: true })
        : lineStreamDecoder.decode(chunkToDecode, { stream: !truncated });
      yield* emitCompleteLines(false);
    }
  });

  yield* Stream.runForEach(stream, processChunk).pipe(
    Effect.catchTags({
      PlatformError: (cause) =>
        new GitCommandError({
          ...gitCommandContext(input),
          detail: "Failed to read Git process output.",
          cause,
        }),
    }),
  );

  if (onLine) {
    if (!truncated && !lineDecoder) lineBuffer += lineStreamDecoder.decode();
    if (lineDecoder) lineBuffer += lineDecoder.decode();
    yield* emitCompleteLines(true);
  }
  return {
    text: decodeGitText(Buffer.concat(chunks), truncated),
    truncated,
  };
});

/** Windows Git needs core.longpaths beyond MAX_PATH (260); OS LongPathsEnabled alone is insufficient. */
const windowsLongPathConfigEnv = (
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv =>
  platform === "win32" ? gitConfigEnv(env, "core.longpaths", "true", platform) : {};

export const makeGitVcsDriverCore = Effect.fn("makeGitVcsDriverCore")(function* () {
  const isThin = yield* isThinWorkspace;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const commandSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const { worktreesDir, worktreeCheckoutCacheDir } = yield* ServerConfig.ServerConfig;
  const digest = yield* Digest.Digest;
  const random = yield* SecureRandom.SecureRandom;
  const hostPlatform = yield* HostProcess.Platform;
  // Keyed by worktree path: a refresh writes beside the index, so removal stops it first.
  const indexRefreshes = yield* FiberMap.make<string>();
  const executeRaw: GitVcsDriver.GitVcsDriver["Service"]["execute"] = Effect.fnUntraced(
    function* (input) {
      const commandInput = {
        ...input,
        args: [...input.args],
      } as const;
      const timeoutMs = input.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : input.timeoutMs;
      const maxOutputBytes = input.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
      const appendTruncationMarker = input.appendTruncationMarker ?? false;

      const runGitCommand = Effect.fn("runGitCommand")(function* () {
        const hostEnv = yield* HostProcess.Environment;
        const baseEnv = {
          ...hostEnv,
          ...unsetInheritedRepositoryEnv(hostEnv, hostPlatform),
          // Concurrent status polls must not take index.lock to save refreshed indexes.
          GIT_OPTIONAL_LOCKS: "0",
          ...input.env,
        };
        const serverEnv = { ...baseEnv, ...serverGitConfigEnv(baseEnv, hostPlatform) };
        const spawnEnv = { ...serverEnv, ...windowsLongPathConfigEnv(hostPlatform, serverEnv) };
        const resolved = yield* resolveSpawnCommand("git", [], { env: spawnEnv });
        const spawnError = (cause: unknown) =>
          new GitCommandError({
            ...gitCommandContext(commandInput),
            detail: "Failed to spawn Git process.",
            cause,
          });
        // cmd wrappers truncate multiline commits; leave git.cmd handling to Node lookup.
        const executable = resolved.shell ? "git" : resolved.command;
        const child = yield* commandSpawner
          .spawn(
            ChildProcess.make(executable, commandInput.args, {
              cwd: commandInput.cwd,
              env: spawnEnv,
              // SIGTERM first lets git remove its lock files; SIGKILL ends one that ignores it.
              forceKillAfter: "1 second",
              ...(runsGitWithoutConsole(hostPlatform, executable, commandInput.args)
                ? { detached: true, windowsHide: true }
                : {}),
            }),
          )
          .pipe(
            Effect.mapError(spawnError),
            // Synchronous spawn throws (such as E2BIG) arrive as defects.
            Effect.catchDefect((cause) => Effect.fail(spawnError(cause))),
          );

        // A reader that stops early leaves Git blocked on a full pipe, and an uninterruptible
        // caller cannot interrupt the exit wait. Forked so the reader's own error is reported.
        const endGitOnError = <A>(effect: Effect.Effect<A, GitCommandError>) =>
          effect.pipe(
            Effect.onError(() =>
              Effect.forkScoped(Effect.ignore(child.kill({ forceKillAfter: "1 second" }))),
            ),
          );

        const [stdout, stderr, exitCode] = yield* Effect.all(
          [
            endGitOnError(
              collectOutput(
                commandInput,
                child.stdout,
                maxOutputBytes,
                appendTruncationMarker,
                input.progress?.onStdoutLine,
                input.keepLineCallbacksAfterTruncation,
              ),
            ),
            endGitOnError(
              collectOutput(
                commandInput,
                child.stderr,
                maxOutputBytes,
                appendTruncationMarker,
                input.progress?.onStderrLine,
                input.keepLineCallbacksAfterTruncation,
              ),
            ),
            child.exitCode.pipe(
              Effect.mapError(
                (cause) =>
                  new GitCommandError({
                    ...gitCommandContext(commandInput),
                    detail: "Failed to read Git process exit code.",
                    cause,
                  }),
              ),
            ),
            input.stdin === undefined
              ? Effect.void
              : endGitOnError(
                  Stream.run(
                    typeof input.stdin === "string"
                      ? Stream.encodeText(Stream.make(input.stdin))
                      : Stream.make(input.stdin),
                    child.stdin,
                  ).pipe(
                    Effect.mapError(
                      (cause) =>
                        new GitCommandError({
                          ...gitCommandContext(commandInput),
                          detail: "Failed to write Git process input.",
                          cause,
                        }),
                    ),
                  ),
                ),
          ],
          { concurrency: "unbounded" },
        ).pipe(Effect.map(([stdout, stderr, exitCode]) => [stdout, stderr, exitCode] as const));

        if (!input.allowNonZeroExit && exitCode !== 0) {
          const reason = classifyGitFailure(stderr.text);
          return yield* new GitCommandError({
            ...gitCommandContext(commandInput),
            ...(reason === null ? {} : { reason }),
            detail: gitFailureDetail(reason),
            exitCode,
            stdoutLength: stdout.text.length,
            stderrLength: stderr.text.length,
          });
        }

        return {
          exitCode,
          stdout: stdout.text,
          stderr: stderr.text,
          stdoutTruncated: stdout.truncated,
          stderrTruncated: stderr.truncated,
        } satisfies GitVcsDriver.ExecuteGitResult;
      });

      const execution = runGitCommand().pipe(Effect.scoped);
      if (timeoutMs === null) {
        return yield* execution;
      }

      return yield* execution.pipe(
        Effect.timeoutOption(timeoutMs),
        Effect.flatMap((result) =>
          Effect.fromOption(
            result,
            () =>
              new GitCommandError({
                ...gitCommandContext(commandInput),
                detail: "Git command timed out.",
              }),
          ),
        ),
      );
    },
  );

  const sharedConfigLocks = new Map<string, Semaphore.Semaphore>();
  const withSharedConfigLock = <A, E>(cwd: string, effect: Effect.Effect<A, E>) =>
    resolveRepositoryPaths(cwd).pipe(
      Effect.orElseSucceed(() => null),
      Effect.flatMap((repositoryPaths) => {
        if (repositoryPaths === null) return effect;
        let lock = sharedConfigLocks.get(repositoryPaths.gitCommonDir);
        if (lock === undefined) {
          lock = Semaphore.makeUnsafe(1);
          sharedConfigLocks.set(repositoryPaths.gitCommonDir, lock);
        }
        return lock.withPermit(effect);
      }),
    );

  const execute: GitVcsDriver.GitVcsDriver["Service"]["execute"] = (input) =>
    executeRaw(input).pipe(
      withMetrics({
        counter: gitCommandsTotal,
        timer: gitCommandDuration,
        attributes: {
          operation: input.operation,
        },
      }),
      (execution) =>
        input.timeoutMs === null || (input.timeoutMs ?? DEFAULT_TIMEOUT_MS) > DEFAULT_TIMEOUT_MS
          ? execution
          : Effect.gen(function* () {
              const lane = (yield* GitVcsDriver.BackgroundGitWork)
                ? backgroundGitProcesses
                : gitProcesses;
              return yield* lane.withPermits(1)(execution);
            }),
      Effect.withSpan(input.operation, {
        kind: "client",
        attributes: {
          "git.operation": input.operation,
          "git.cwd": input.cwd,
          "git.args_count": input.args.length,
        },
      }),
      // Outside the process permit: resolving the repository may itself need one.
      (execution) =>
        input.writesSharedConfig ? withSharedConfigLock(input.cwd, execution) : execution,
    );

  const checkoutCache = yield* makeWorktreeCheckoutCache({
    cacheDir: worktreeCheckoutCacheDir,
    execute,
  });

  const executeGit = (
    operation: string,
    cwd: string,
    args: readonly string[],
    options: ExecuteGitOptions = {},
  ): Effect.Effect<GitVcsDriver.ExecuteGitResult, GitCommandError> =>
    execute({
      operation,
      cwd,
      args,
      ...(options.stdin !== undefined ? { stdin: options.stdin } : {}),
      ...(options.env !== undefined ? { env: options.env } : {}),
      allowNonZeroExit: true,
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.maxOutputBytes !== undefined ? { maxOutputBytes: options.maxOutputBytes } : {}),
      ...(options.appendTruncationMarker !== undefined
        ? { appendTruncationMarker: options.appendTruncationMarker }
        : {}),
      ...(options.keepLineCallbacksAfterTruncation
        ? { keepLineCallbacksAfterTruncation: true }
        : {}),
      ...(options.progress ? { progress: options.progress } : {}),
      ...(options.writesSharedConfig ? { writesSharedConfig: true } : {}),
    }).pipe(
      Effect.flatMap((result) => {
        if (options.allowNonZeroExit || result.exitCode === 0) {
          return Effect.succeed(result);
        }
        const reason = classifyGitFailure(result.stderr);
        return Effect.fail(
          new GitCommandError({
            ...gitCommandContext({ operation, cwd, args }),
            ...(reason === null ? {} : { reason }),
            detail: options.fallbackErrorDetail ?? gitFailureDetail(reason),
            ...(result.exitCode === null ? {} : { exitCode: result.exitCode }),
            stdoutLength: result.stdout.length,
            stderrLength: result.stderr.length,
          }),
        );
      }),
    );

  const executeGitWithStableDiagnostics = (
    operation: string,
    cwd: string,
    args: readonly string[],
    options: ExecuteGitOptions = {},
  ): Effect.Effect<GitVcsDriver.ExecuteGitResult, GitCommandError> =>
    executeGit(operation, cwd, args, {
      ...options,
      env: {
        ...options.env,
        // English diagnostics without overriding LC_CTYPE, which hooks inherit.
        LANGUAGE: "C",
      },
    });

  const runGit = (
    operation: string,
    cwd: string,
    args: readonly string[],
    options: ExecuteGitOptions = {},
  ): Effect.Effect<void, GitCommandError> =>
    executeGit(operation, cwd, args, options).pipe(Effect.asVoid);

  const runGitStdout = (
    operation: string,
    cwd: string,
    args: readonly string[],
    allowNonZeroExit = false,
  ): Effect.Effect<string, GitCommandError> =>
    executeGit(operation, cwd, args, { allowNonZeroExit }).pipe(
      Effect.map((result) => result.stdout),
    );

  // Pre-2.36 Git rejects worktree list -z; normalize its line fallback to NUL records.
  const executeWorktreeList = Effect.fn("executeWorktreeList")(function* (
    operation: string,
    cwd: string,
    gitArgs: readonly string[],
    options: ExecuteGitOptions = {},
  ) {
    const args = [...gitArgs, "worktree", "list", "--porcelain"];
    const result = yield* executeGit(operation, cwd, [...args, "-z"], {
      ...options,
      allowNonZeroExit: true,
    });
    if (result.exitCode === 0) return result;
    const lineResult = yield* executeGit(operation, cwd, args, options);
    return { ...lineResult, stdout: lineResult.stdout.replaceAll("\n", "\0") };
  });

  const readWorktreeBranchPaths = Effect.fn("GitVcsDriver.readWorktreeBranchPaths")(function* (
    gitCommonDir: string,
  ) {
    const cwd = path.basename(gitCommonDir) === ".git" ? path.dirname(gitCommonDir) : gitCommonDir;
    const result = yield* executeWorktreeList(
      "GitVcsDriver.readWorktreeBranchPaths",
      cwd,
      ["--git-dir", gitCommonDir],
      { allowNonZeroExit: true, maxOutputBytes: 16 * 1024 * 1024 },
    );
    if (result.exitCode !== 0) return null;

    const entries = [...parseWorktreeBranchPaths(result.stdout)].map(
      ([branchName, worktreePath]) =>
        [branchName, path.normalize(path.resolve(worktreePath))] as const,
    );
    // Without core.worktree, Git reports a separate git dir as the main checkout.
    const normalizedGitCommonDir = path.normalize(path.resolve(gitCommonDir));
    const existing = yield* Effect.filter(
      entries,
      ([, worktreePath]) =>
        worktreePath === normalizedGitCommonDir
          ? Effect.succeed(false)
          : fileSystem.stat(worktreePath).pipe(
              Effect.as(true),
              Effect.orElseSucceed(() => false),
            ),
      { concurrency: 16 },
    );
    return {
      paths: new Map(existing),
      stamp: existing
        .map((entry) => JSON.stringify(entry))
        .sort()
        .join("\n"),
    };
  });

  // Share overlapping reads without retaining occupancy across external Git commands.
  const worktreeBranchPathsCache = yield* Cache.makeWith(readWorktreeBranchPaths, {
    capacity: LIST_REFS_SNAPSHOT_CACHE_CAPACITY,
    timeToLive: () => Duration.zero,
  });

  const branchExists = (cwd: string, refName: string): Effect.Effect<boolean, GitCommandError> =>
    executeGit(
      "GitVcsDriver.branchExists",
      cwd,
      ["show-ref", "--verify", "--quiet", `refs/heads/${refName}`],
      {
        allowNonZeroExit: true,
        timeoutMs: 5_000,
      },
    ).pipe(Effect.map((result) => result.exitCode === 0));

  // `--abbrev-ref` prints `remotes/origin/<name>` when a local `origin/<name>` branch exists.
  const readCurrentUpstreamRef = Effect.fn("readCurrentUpstreamRef")(function* (
    cwd: string,
    branch?: string,
  ) {
    const spec = `${branch ?? ""}@{upstream}`;
    const upstreamRef = yield* runGitStdout(
      "GitVcsDriver.resolveCurrentUpstream",
      cwd,
      ["rev-parse", "--symbolic-full-name", spec],
      true,
    ).pipe(
      Effect.map((stdout) => trimAsciiWhitespace(stdout).replace(/^refs\/(?:remotes|heads)\//, "")),
    );

    if (upstreamRef.length === 0 || upstreamRef === spec) {
      return null;
    }
    return upstreamRef;
  });

  const resolveCurrentUpstream = Effect.fn("resolveCurrentUpstream")(function* (
    cwd: string,
    knownUpstreamRef?: string,
  ) {
    const upstreamRef = knownUpstreamRef ?? (yield* readCurrentUpstreamRef(cwd));
    if (upstreamRef === null) {
      return null;
    }

    const remoteNames = yield* runGitStdout("GitVcsDriver.listRemoteNames", cwd, ["remote"]).pipe(
      Effect.map(parseRemoteNames),
      Effect.orElseSucceed((): ReadonlyArray<string> => []),
    );
    return (
      parseUpstreamRefWithRemoteNames(upstreamRef, remoteNames) ??
      parseUpstreamRefByFirstSeparator(upstreamRef)
    );
  });

  const resolveGitCommonDirOutput = Effect.fn("resolveGitCommonDirOutput")(function* (
    cwd: string,
    commonDirOutput: string,
  ) {
    // Git reports relative paths from the physical cwd, which can differ from a symlink.
    const physicalCwd = yield* fileSystem.realPath(cwd).pipe(Effect.orElseSucceed(() => cwd));
    const resolvedGitCommonDir = path.isAbsolute(commonDirOutput)
      ? path.normalize(commonDirOutput)
      : path.resolve(physicalCwd, commonDirOutput);
    return yield* fileSystem
      .realPath(resolvedGitCommonDir)
      .pipe(Effect.orElseSucceed(() => resolvedGitCommonDir));
  });

  const readGitCommonDir = Effect.fn("readGitCommonDir")(function* (cwd: string) {
    const commonDirResult = yield* executeGitWithStableDiagnostics(
      "GitVcsDriver.resolveRepositoryPaths.commonDir",
      cwd,
      ["rev-parse", "--git-common-dir"],
      {
        timeoutMs: 5_000,
        allowNonZeroExit: true,
      },
    );
    if (commonDirResult.exitCode !== 0) {
      const stderr = commonDirResult.stderr.trim();
      if (isNonRepositoryGitStderr(stderr)) {
        return null;
      }
      return yield* new GitCommandError({
        ...gitCommandContext({
          operation: "GitVcsDriver.resolveRepositoryPaths.commonDir",
          cwd,
          args: ["rev-parse", "--git-common-dir"],
        }),
        detail: "Failed to resolve the Git common directory.",
        exitCode: commonDirResult.exitCode,
        stdoutLength: commonDirResult.stdout.length,
        stderrLength: commonDirResult.stderr.length,
      });
    }

    return yield* resolveGitCommonDirOutput(cwd, commonDirResult.stdout.replace(/\n$/, ""));
  });

  const normalizeWorktreeRootOutput = (cwd: string, output: string) =>
    output.length > 0
      ? path.normalize(path.isAbsolute(output) ? output : path.resolve(cwd, output))
      : null;

  const readWorktreeRoot = Effect.fn("readWorktreeRoot")(function* (cwd: string) {
    const result = yield* executeGit(
      "GitVcsDriver.resolveRepositoryPaths.worktreeRoot",
      cwd,
      ["rev-parse", "--show-toplevel"],
      {
        timeoutMs: 5_000,
        allowNonZeroExit: true,
      },
    );
    // Git terminates --show-toplevel with exactly one "\n" on every platform (stdout is
    // binary mode on Windows). Whitespace before it belongs to the path and must survive,
    // because this root becomes the editor target for every repository-relative status path.
    const output = result.stdout.endsWith("\n") ? result.stdout.slice(0, -1) : result.stdout;
    return result.exitCode === 0 ? normalizeWorktreeRootOutput(cwd, output) : null;
  });

  const readCurrentBranch = (operation: string, cwd: string) =>
    executeGit(operation, cwd, ["symbolic-ref", "--quiet", "HEAD"], {
      timeoutMs: 5_000,
      allowNonZeroExit: true,
    }).pipe(
      Effect.map((result) => (result.exitCode === 0 ? branchNameFromHeadRef(result.stdout) : null)),
    );

  const resolveRepositoryPathsUncached = Effect.fn("resolveRepositoryPathsUncached")(function* (
    cwd: string,
  ) {
    const layout = yield* executeGitWithStableDiagnostics(
      "GitVcsDriver.resolveRepositoryPaths.layout",
      cwd,
      ["rev-parse", "--git-common-dir", "--show-toplevel"],
      { timeoutMs: 5_000, allowNonZeroExit: true },
    );
    // --show-toplevel fails outside a work tree (a bare repository), and a newline in either
    // path splits the output further; both fall back to separate reads.
    const fields = layout.stdout.replace(/\n$/, "").split("\n");
    const [commonDirOutput, worktreeRootOutput] =
      layout.exitCode === 0 && fields.length === 2 && fields.every((field) => field.length > 0)
        ? fields
        : [];
    const gitCommonDir =
      commonDirOutput === undefined
        ? yield* readGitCommonDir(cwd)
        : yield* resolveGitCommonDirOutput(cwd, commonDirOutput);
    if (gitCommonDir === null) return null;
    const worktreeRoot =
      worktreeRootOutput !== undefined
        ? normalizeWorktreeRootOutput(cwd, worktreeRootOutput)
        : layout.exitCode === 0
          ? yield* readWorktreeRoot(cwd)
          : null;
    // Git reports physical roots, so resolve project aliases before comparing.
    const isAtRepositoryRoot =
      worktreeRoot === null
        ? undefined
        : yield* fileSystem.realPath(cwd).pipe(
            Effect.map((physicalCwd) => path.relative(worktreeRoot, physicalCwd) === ""),
            Effect.orElseSucceed(() => undefined),
          );

    return {
      gitCommonDir,
      worktreeRoot,
      isAtRepositoryRoot,
    } satisfies GitRepositoryPaths;
  });

  const repositoryPathsCache = yield* Cache.makeWith(
    (cwd: string) => resolveRepositoryPathsUncached(cwd),
    {
      capacity: REPOSITORY_PATHS_CACHE_CAPACITY,
      timeToLive: Exit.match({
        onSuccess: (repositoryPaths) =>
          repositoryPaths === null ? NON_REPOSITORY_PATHS_CACHE_TTL : REPOSITORY_PATHS_CACHE_TTL,
        onFailure: () => Duration.zero,
      }),
    },
  );
  const repositoryPathsRefreshCache = yield* Cache.makeWith(
    (cwd: string) =>
      Cache.invalidate(repositoryPathsCache, cwd).pipe(
        Effect.andThen(Cache.get(repositoryPathsCache, cwd)),
      ),
    {
      capacity: REPOSITORY_PATHS_CACHE_CAPACITY,
      timeToLive: Exit.match({
        onSuccess: (repositoryPaths) =>
          repositoryPaths === null
            ? NON_REPOSITORY_PATHS_CACHE_TTL
            : REPOSITORY_PATHS_REFRESH_COALESCE_TTL,
        onFailure: () => Duration.zero,
      }),
    },
  );
  const normalizeRepositoryPathsCacheKey = (cwd: string) => path.normalize(path.resolve(cwd));
  const resolveRepositoryPaths = (cwd: string, refresh = false) => {
    const cacheKey = normalizeRepositoryPathsCacheKey(cwd);
    return Cache.get(refresh ? repositoryPathsRefreshCache : repositoryPathsCache, cacheKey);
  };

  const defaultBranchCache = yield* Cache.makeWith(
    (gitCommonDir: string) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const fetchCwd =
          path.basename(gitCommonDir) === ".git" ? path.dirname(gitCommonDir) : gitCommonDir;
        return yield* resolvePrimaryDefaultBranchName(fetchCwd, ["--git-dir", gitCommonDir]);
      }),
    {
      capacity: 2_048,
      timeToLive: Exit.match({
        onSuccess: () => STATUS_DEFAULT_BRANCH_CACHE_TTL,
        onFailure: () => Duration.zero,
      }),
    },
  );
  const primaryRemoteExistsCache = yield* Cache.makeWith(
    (gitCommonDir: string) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const fetchCwd =
          path.basename(gitCommonDir) === ".git" ? path.dirname(gitCommonDir) : gitCommonDir;
        return yield* executeGit(
          "GitVcsDriver.statusDetails.primaryRemoteExists",
          fetchCwd,
          ["--git-dir", gitCommonDir, "remote"],
          { allowNonZeroExit: true },
        ).pipe(Effect.map((result) => result.exitCode === 0 && result.stdout.length > 0));
      }),
    {
      capacity: 2_048,
      // A remote added outside z3code must show on the next status read, so only a hit is kept.
      timeToLive: Exit.match({
        onSuccess: (exists) => (exists ? STATUS_ORIGIN_EXISTS_CACHE_TTL : Duration.zero),
        onFailure: () => Duration.zero,
      }),
    },
  );
  const invalidateStatusStaticCaches = Effect.fn("GitVcsDriverCore.invalidateStatusStaticCaches")(
    function* (cwd: string, gitCommonDir?: string | null) {
      const commonDir =
        gitCommonDir === undefined
          ? yield* readGitCommonDir(cwd).pipe(
              Effect.catchTags({ GitCommandError: () => Effect.succeed(null) }),
            )
          : gitCommonDir;
      const cacheKey = commonDir ?? normalizeRepositoryPathsCacheKey(cwd);
      yield* Cache.invalidate(defaultBranchCache, cacheKey);
      yield* Cache.invalidate(primaryRemoteExistsCache, cacheKey);
    },
  );

  const resolveGitCommonDir = Effect.fn("resolveGitCommonDir")(function* (cwd: string) {
    const repositoryPaths = yield* resolveRepositoryPaths(cwd);
    if (repositoryPaths !== null) {
      return repositoryPaths.gitCommonDir;
    }
    return yield* new GitCommandError({
      ...gitCommandContext({
        operation: "GitVcsDriver.resolveGitCommonDir",
        cwd,
        args: ["rev-parse", "--git-common-dir"],
      }),
      detail: "Cannot resolve a Git common directory outside a repository.",
    });
  });

  const readBranchPickerRefs = Effect.fn("GitVcsDriver.readBranchPickerRefs")(
    function* (cwd: string) {
      const result = yield* executeGit(
        "GitVcsDriver.readBranchPickerRefs",
        cwd,
        ["show-ref", "--head"],
        {
          allowNonZeroExit: true,
          maxOutputBytes: REF_SNAPSHOT_MAX_OUTPUT_BYTES,
        },
      );
      if (result.exitCode !== 0 || result.stdoutTruncated) return null;
      const visibleRefs = filterPrivateCheckpointRefs(result.stdout);
      const symbolicHead = yield* executeGit(
        "GitVcsDriver.readBranchPickerRefs",
        cwd,
        ["symbolic-ref", "--quiet", "HEAD"],
        { allowNonZeroExit: true },
      );
      // Exit 1 means detached HEAD; other failures require a full status read.
      if (symbolicHead.exitCode !== 0 && symbolicHead.exitCode !== 1) return null;
      // Deepening a shallow clone changes ancestry without moving refs.
      const gitCommonDir = yield* resolveGitCommonDir(cwd);
      const shallowPath = path.join(gitCommonDir, "shallow");
      const shallow = (yield* fileSystem.exists(shallowPath))
        ? yield* fileSystem.readFileString(shallowPath)
        : "";
      return `${visibleRefs}\0${symbolicHead.stdout}\0${shallow}`;
    },
    Effect.orElseSucceed(() => null),
  );

  const lastRefSnapshotDigestByCwd = new Map<string, string>();
  const readRefSnapshot: GitVcsDriver.GitVcsDriver["Service"]["readRefSnapshot"] = Effect.fn(
    "GitVcsDriver.readRefSnapshot",
  )(
    function* (cwd, refs) {
      const gitCommonDir = yield* resolveGitCommonDir(cwd);
      const localRefs = refs ?? (yield* readBranchPickerRefs(cwd));
      const worktrees =
        localRefs === null
          ? null
          : yield* Cache.get(worktreeBranchPathsCache, gitCommonDir).pipe(
              Effect.timeoutOption(5_000),
              Effect.map(Option.getOrNull),
            );
      const snapshot =
        localRefs === null || worktrees === null ? null : `${localRefs}\0${worktrees.stamp}`;
      // Clients reload the branch list when this changes or is missing, so a coalesced list read
      // before the change must not answer that reload.
      const snapshotDigest = snapshot === null ? null : yield* sha256Hex(snapshot);
      if (snapshotDigest === null || lastRefSnapshotDigestByCwd.get(cwd) !== snapshotDigest) {
        lastRefSnapshotDigestByCwd.delete(cwd);
        if (snapshotDigest !== null) lastRefSnapshotDigestByCwd.set(cwd, snapshotDigest);
        if (lastRefSnapshotDigestByCwd.size > REPOSITORY_PATHS_CACHE_CAPACITY) {
          const oldestCwd = lastRefSnapshotDigestByCwd.keys().next().value;
          if (oldestCwd !== undefined) lastRefSnapshotDigestByCwd.delete(oldestCwd);
        }
        yield* invalidateListRefsSnapshots(gitCommonDir, currentListRefsGeneration(gitCommonDir));
      }
      return snapshot;
    },
    Effect.orElseSucceed(() => null),
  );

  const resolveDefaultBranchName = (
    cwd: string,
    remoteName: string,
    gitDirArgs: ReadonlyArray<string> = [],
  ): Effect.Effect<string | null, GitCommandError> =>
    executeGit(
      "GitVcsDriver.resolveDefaultBranchName",
      cwd,
      // Unlike `symbolic-ref`, this fails when the remote deleted the branch HEAD points at.
      [
        ...gitDirArgs,
        "rev-parse",
        "--verify",
        "--quiet",
        "--symbolic-full-name",
        `refs/remotes/${remoteName}/HEAD`,
      ],
      { allowNonZeroExit: true },
    ).pipe(
      Effect.map((result) => {
        if (result.exitCode !== 0) {
          return null;
        }
        return parseDefaultBranchFromRemoteHeadRef(result.stdout, remoteName);
      }),
    );

  const remoteBranchExists: GitVcsDriver.GitVcsDriver["Service"]["remoteBranchExists"] = (input) =>
    executeGit(
      "GitVcsDriver.remoteBranchExists",
      input.cwd,
      ["show-ref", "--verify", "--quiet", `refs/remotes/${input.remoteName}/${input.refName}`],
      {
        allowNonZeroExit: true,
      },
    ).pipe(Effect.map((result) => result.exitCode === 0));

  const remoteExists: GitVcsDriver.GitVcsDriver["Service"]["remoteExists"] = (input) =>
    executeGit(
      "GitVcsDriver.remoteExists",
      input.cwd,
      ["remote", "get-url", "--", input.remoteName],
      {
        allowNonZeroExit: true,
      },
    ).pipe(Effect.map((result) => result.exitCode === 0));

  const originRemoteExists = (cwd: string): Effect.Effect<boolean, GitCommandError> =>
    remoteExists({ cwd, remoteName: "origin" });

  const listRemoteNames = (
    cwd: string,
    gitDirArgs: ReadonlyArray<string> = [],
  ): Effect.Effect<ReadonlyArray<string>, GitCommandError> =>
    runGitStdout("GitVcsDriver.listRemoteNames", cwd, [...gitDirArgs, "remote"]).pipe(
      Effect.map(parseRemoteNamesInGitOrder),
    );

  // Only the destination remote's prefix is dropped; `alice/fix` pushed to origin keeps its full name.
  const resolvePublishBranchName = (branchName: string, remoteName: string) =>
    parseRemoteRefWithRemoteNames(branchName, [remoteName])?.branchName ?? branchName;

  const hasAnyRemote = (cwd: string) =>
    resolveRepositoryPaths(cwd).pipe(
      Effect.orElseSucceed(() => null),
      Effect.flatMap((paths) =>
        paths === null
          ? listRemoteNames(cwd).pipe(Effect.map((remoteNames) => remoteNames.length > 0))
          : Cache.get(primaryRemoteExistsCache, paths.gitCommonDir),
      ),
    );

  // Local-only repositories are normal and status polls them, so the span succeeds with null.
  // Callers that need a remote fail in their own span.
  const findPrimaryRemoteName = Effect.fn("resolvePrimaryRemoteName")(function* (cwd: string) {
    if (!(yield* hasAnyRemote(cwd))) {
      return null;
    }
    if (yield* originRemoteExists(cwd)) {
      return "origin";
    }
    const [firstRemote] = yield* listRemoteNames(cwd);
    return firstRemote ?? null;
  });

  const resolvePrimaryDefaultBranchName = Effect.fn("GitVcsDriver.resolvePrimaryDefaultBranchName")(
    function* (cwd: string, gitDirArgs: ReadonlyArray<string> = []) {
      const originDefault = yield* resolveDefaultBranchName(cwd, "origin", gitDirArgs);
      if (originDefault !== null) return originDefault;
      const remoteNames = yield* listRemoteNames(cwd, gitDirArgs);
      const [firstRemote] = remoteNames;
      return firstRemote === undefined || remoteNames.includes("origin")
        ? null
        : yield* resolveDefaultBranchName(cwd, firstRemote, gitDirArgs);
    },
  );

  const resolvePrimaryRemoteName = (cwd: string) =>
    findPrimaryRemoteName(cwd).pipe(
      Effect.filterOrFail(
        (remoteName): remoteName is string => remoteName !== null,
        () =>
          new GitCommandError({
            ...gitCommandContext({
              operation: "GitVcsDriver.resolvePrimaryRemoteName",
              cwd,
              args: ["remote"],
            }),
            detail: "No git remote is configured for this repository.",
          }),
      ),
    );

  const resolveConfiguredPushRemoteName = Effect.fn("resolveConfiguredPushRemoteName")(function* (
    cwd: string,
    refName: string,
  ) {
    const branchPushRemote = yield* runGitStdout(
      "GitVcsDriver.resolvePushRemoteName.branchPushRemote",
      cwd,
      ["config", "--get", `branch.${refName}.pushRemote`],
      true,
    ).pipe(Effect.map(trimAsciiWhitespace));
    if (branchPushRemote.length > 0) {
      return branchPushRemote;
    }

    const pushDefaultRemote = yield* runGitStdout(
      "GitVcsDriver.resolvePushRemoteName.remotePushDefault",
      cwd,
      ["config", "--get", "remote.pushDefault"],
      true,
    ).pipe(Effect.map(trimAsciiWhitespace));
    return pushDefaultRemote.length > 0 ? pushDefaultRemote : null;
  });

  const isAncestorRef = (cwd: string, ancestor: string, descendant: string) =>
    executeGit(
      "GitVcsDriver.resolvePublishedBranchRef.isAncestor",
      cwd,
      ["merge-base", "--is-ancestor", ancestor, descendant],
      { allowNonZeroExit: true },
    ).pipe(Effect.map((result) => result.exitCode === 0));

  // Deleting a branch also drops its `pushRemote`, so every remote is checked under the name a
  // push publishes to, and the full local name for a `branch.<name>.remote = .` publish.
  // The newest tip wins; diverged tips keep the push remote, then the primary, and the full name
  // before the stripped one, which for `origin/main` is the default branch.
  const resolvePublishedBranchRef = Effect.fn("resolvePublishedBranchRef")(function* (
    cwd: string,
    branch: string,
  ) {
    const pushRemoteName = yield* resolveConfiguredPushRemoteName(cwd, branch).pipe(
      Effect.orElseSucceed(() => null),
    );
    const primaryRemoteName = yield* findPrimaryRemoteName(cwd).pipe(
      Effect.orElseSucceed(() => null),
    );
    const remoteNames = yield* listRemoteNames(cwd);
    let published: string | null = null;
    const refNames = new Set<string>();
    for (const remoteName of [pushRemoteName, primaryRemoteName, ...remoteNames]) {
      if (remoteName === null || !remoteNames.includes(remoteName)) continue;
      refNames.add(`refs/remotes/${remoteName}/${branch}`);
      refNames.add(`refs/remotes/${remoteName}/${resolvePublishBranchName(branch, remoteName)}`);
    }
    for (const refName of refNames) {
      const exists = yield* executeGit(
        "GitVcsDriver.resolvePublishedBranchRef.hasCommit",
        cwd,
        ["rev-parse", "--verify", "--quiet", `${refName}^{commit}`],
        { allowNonZeroExit: true },
      ).pipe(Effect.map((result) => result.exitCode === 0));
      if (!exists) continue;
      if (
        published === null ||
        (!(yield* isAncestorRef(cwd, refName, published)) &&
          (yield* isAncestorRef(cwd, published, refName)))
      ) {
        published = refName;
      }
    }
    return published;
  });

  const resolveComparisonBaseRef = Effect.fn("resolveComparisonBaseRef")(function* (
    cwd: string,
    baseRef: string,
  ) {
    const comparisonRef =
      baseRef.startsWith("refs/heads/") || baseRef.startsWith("refs/remotes/")
        ? baseRef
        : baseRef.includes("/") && !baseRef.startsWith("refs/")
          ? `refs/remotes/${baseRef}`
          : null;
    if (comparisonRef === null) return null;
    const resolved = yield* executeGit(
      "GitVcsDriver.resolveComparisonBaseRef",
      cwd,
      ["show-ref", "--verify", "--quiet", comparisonRef],
      { allowNonZeroExit: true },
    );
    return resolved.exitCode === 0 ? { baseRef, comparisonRef } : null;
  });

  // Tracking may point to a different remote than the primary one. Resolve its
  // full ref so a similarly named local branch or tag cannot shadow it.
  const resolveTrackedRemoteBaseRef = Effect.fn("resolveTrackedRemoteBaseRef")(function* (
    cwd: string,
    refName: string,
  ) {
    const upstream = yield* executeGit(
      "GitVcsDriver.resolveTrackedRemoteBaseRef",
      cwd,
      ["rev-parse", "--symbolic-full-name", `${refName}@{upstream}`],
      { allowNonZeroExit: true },
    );
    const comparisonRef = trimAsciiWhitespace(upstream.stdout);
    if (upstream.exitCode !== 0 || !comparisonRef.startsWith("refs/remotes/")) return null;
    return { baseRef: comparisonRef.slice("refs/remotes/".length), comparisonRef };
  });

  const findBaseBranchForNoUpstream = Effect.fn("resolveBaseBranchForNoUpstream")(function* (
    cwd: string,
    refName: string,
    options?: { readonly allowRemoteOfCurrent?: boolean },
    trace?: { dependsOnRemoteOfCurrent: boolean; degraded: boolean },
  ) {
    const configuredBaseRef = yield* readConfigValue(
      cwd,
      `branch.${refName}.z3code-merge-base-ref`,
    );
    if (
      configuredBaseRef?.startsWith("refs/heads/") ||
      configuredBaseRef?.startsWith("refs/remotes/")
    ) {
      const base = yield* resolveComparisonBaseRef(cwd, configuredBaseRef);
      if (base !== null) {
        const shortRef = configuredBaseRef.replace(/^refs\/remotes\//, "");
        return {
          ...base,
          baseRef: (yield* branchExists(cwd, shortRef)) ? configuredBaseRef : shortRef,
        };
      }
    }

    const configuredBaseBranch = (yield* readBranchBase(cwd, refName)) ?? "";
    const configuredBase = yield* resolveComparisonBaseRef(cwd, configuredBaseBranch);
    if (
      configuredBase !== null &&
      configuredBaseBranch.includes("/") &&
      !configuredBaseBranch.startsWith("refs/") &&
      (yield* branchExists(cwd, configuredBaseBranch))
    ) {
      const comparisonRef = `refs/heads/${configuredBaseBranch}`;
      return { baseRef: comparisonRef, comparisonRef };
    }
    if (configuredBase !== null) return configuredBase;
    if (configuredBaseBranch.length > 0 && configuredBaseBranch !== refName) {
      const trackedBase = yield* resolveTrackedRemoteBaseRef(cwd, configuredBaseBranch);
      if (trackedBase !== null) return trackedBase;
    }

    const primaryRemoteName = yield* findPrimaryRemoteName(cwd).pipe(
      Effect.orElseSucceed(() => {
        if (trace) trace.degraded = true;
        return null;
      }),
    );
    const candidates = [
      Effect.succeed(configuredBaseBranch),
      primaryRemoteName === null
        ? Effect.succeed(null)
        : resolveDefaultBranchName(cwd, primaryRemoteName),
      ...DEFAULT_BASE_BRANCH_CANDIDATES.map(Effect.succeed),
    ];

    for (const readCandidate of candidates) {
      const candidate = yield* readCandidate;
      if (!candidate) {
        continue;
      }

      const remotePrefix =
        primaryRemoteName && primaryRemoteName !== "origin" ? `${primaryRemoteName}/` : null;
      const normalizedCandidate = candidate.startsWith("origin/")
        ? candidate.slice("origin/".length)
        : remotePrefix && candidate.startsWith(remotePrefix)
          ? candidate.slice(remotePrefix.length)
          : candidate;
      if (normalizedCandidate.length === 0) {
        continue;
      }
      if (normalizedCandidate === refName) {
        // Without allowRemoteOfCurrent the answer it would have given here is unknown.
        if (trace) trace.dependsOnRemoteOfCurrent = true;
        if (options?.allowRemoteOfCurrent) {
          const trackedRemoteBase = yield* resolveTrackedRemoteBaseRef(cwd, refName);
          if (trackedRemoteBase !== null) return trackedRemoteBase;
          if (trace) trace.dependsOnRemoteOfCurrent = false;
          if (
            primaryRemoteName &&
            (yield* remoteBranchExists({
              cwd,
              remoteName: primaryRemoteName,
              refName: normalizedCandidate,
            }))
          ) {
            if (trace) trace.dependsOnRemoteOfCurrent = true;
            return {
              baseRef: `${primaryRemoteName}/${normalizedCandidate}`,
              comparisonRef: `refs/remotes/${primaryRemoteName}/${normalizedCandidate}`,
            };
          }
        }
        continue;
      }

      if (
        primaryRemoteName &&
        (yield* remoteBranchExists({
          cwd,
          remoteName: primaryRemoteName,
          refName: normalizedCandidate,
        }))
      ) {
        return {
          baseRef: `${primaryRemoteName}/${normalizedCandidate}`,
          comparisonRef: `refs/remotes/${primaryRemoteName}/${normalizedCandidate}`,
        };
      }

      if (yield* branchExists(cwd, normalizedCandidate)) {
        return {
          baseRef: normalizedCandidate,
          comparisonRef: `refs/heads/${normalizedCandidate}`,
        };
      }
    }

    return null;
  });

  // Base selection reads config, which refs exist and each remote's HEAD target, never where a ref
  // points, so commits and fetches keep the stamp. packed-refs names are re-read only when the file
  // changes (repack, packed delete); a loose ref shadowing a packed one adds no name. Reftable keeps
  // no names in files, so its table list's stat stands in for them.
  const packedRefNames = new Map<
    string,
    { readonly token: string; readonly hash: string; readonly names: ReadonlySet<string> }
  >();
  const sha256Hex = (text: string) =>
    Effect.map(digest.digest(Digest.sha256, new TextEncoder().encode(text)), Hex.encode);
  const readBaseBranchInputsStamp = Effect.fn("GitVcsDriverCore.readBaseBranchInputsStamp")(
    function* (cwd: string, gitCommonDir: string) {
      const effectiveConfig = yield* executeGit(
        "GitVcsDriver.readBaseBranchInputsStamp",
        cwd,
        ["config", "--list", "-z"],
        { allowNonZeroExit: true },
      );
      if (effectiveConfig.exitCode !== 0 || effectiveConfig.stdoutTruncated) return null;
      const statToken = (target: string) =>
        fileSystem.stat(target).pipe(
          Effect.map(
            (info) =>
              `${Option.getOrElse(info.ino, () => "")}:${info.size}:${Option.match(info.mtime, {
                onNone: () => "",
                onSome: (mtime) => mtime.getTime(),
              })}`,
          ),
          Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("-")),
        );
      const packedRefsPath = path.join(gitCommonDir, "packed-refs");
      const [packedToken, reftableToken] = yield* Effect.all(
        [statToken(packedRefsPath), statToken(path.join(gitCommonDir, "reftable", "tables.list"))],
        { concurrency: "unbounded" },
      );
      let packed = packedRefNames.get(gitCommonDir);
      if (packed?.token !== packedToken) {
        const contents =
          packedToken === "-"
            ? ""
            : yield* fileSystem
                .readFileString(packedRefsPath)
                .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")));
        const names = contents
          .split("\n")
          .map((line) => line.slice(line.indexOf(" ") + 1))
          .filter((name) => name.startsWith("refs/heads/") || name.startsWith("refs/remotes/"));
        packed = {
          token: packedToken,
          hash: yield* sha256Hex(names.join("\0")),
          names: new Set(names),
        };
        packedRefNames.set(gitCommonDir, packed);
      }
      const remotesDirectory = path.join(gitCommonDir, "refs", "remotes");
      const directories = [path.join(gitCommonDir, "refs", "heads"), remotesDirectory];
      const looseNames: Array<string> = [];
      const remoteHeads: Array<string> = [];
      for (let index = 0; index < directories.length; index++) {
        const directory = directories[index]!;
        const entries = yield* fileSystem
          .readDirectoryEntries(directory)
          .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])));
        for (const entry of entries.toSorted((a, b) => a.name.localeCompare(b.name))) {
          const entryPath = path.join(directory, entry.name);
          if (entry.type === "Directory") {
            directories.push(entryPath);
            continue;
          }
          const name = path.relative(gitCommonDir, entryPath).split(path.sep).join("/");
          if (!packed.names.has(name)) looseNames.push(name);
          // A remote name may contain "/", so its HEAD can sit deeper than refs/remotes/<name>.
          if (entry.name === "HEAD" && directory.startsWith(remotesDirectory + path.sep)) {
            remoteHeads.push(entryPath);
          }
        }
      }
      const remoteHeadTargets = yield* Effect.forEach(
        remoteHeads,
        (head) =>
          fileSystem.readFileString(head).pipe(
            Effect.map((target) => `${head}=${target}`),
            Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(`${head}=-`)),
          ),
        { concurrency: "unbounded" },
      );
      // Hashed: names alone reach ~1 MB in busy repositories, and keys behind a stale stamp
      // linger in the cache until its capacity evicts them.
      return yield* sha256Hex(
        [
          effectiveConfig.stdout,
          packed.hash,
          reftableToken,
          ...looseNames,
          ...remoteHeadTargets,
        ].join("\0"),
      );
    },
  );
  const readCurrentBaseBranchInputsStamp = Effect.fnUntraced(function* (cwd: string) {
    const gitCommonDir = (yield* resolveRepositoryPaths(cwd).pipe(Effect.orElseSucceed(() => null)))
      ?.gitCommonDir;
    if (gitCommonDir === undefined) return null;
    return yield* readBaseBranchInputsStamp(cwd, gitCommonDir).pipe(
      Effect.orElseSucceed(() => null),
    );
  });
  // The stamp lives in the value, not the key: a key per stamp would leave every superseded
  // stamp's entry behind until capacity evicts it, since TTL only expires a key that is read again.
  const baseBranchCache = yield* Cache.makeWith(
    Effect.fnUntraced(function* (key: BaseBranchCacheKey) {
      const inputsStamp = yield* readCurrentBaseBranchInputsStamp(key.cwd);
      const trace = { dependsOnRemoteOfCurrent: false, degraded: false };
      const base = yield* findBaseBranchForNoUpstream(
        key.cwd,
        key.refName,
        { allowRemoteOfCurrent: key.allowRemoteOfCurrent },
        trace,
      );
      return { base, inputsStamp, ...trace };
    }),
    {
      capacity: 2_048,
      timeToLive: Exit.match({
        onSuccess: () => BASE_BRANCH_CACHE_TTL,
        onFailure: () => Duration.zero,
      }),
    },
  );
  const resolveBaseBranchForNoUpstream = Effect.fn("resolveBaseBranchForNoUpstream.cached")(
    function* (
      cwd: string,
      refName: string,
      options?: { readonly allowRemoteOfCurrent?: boolean },
    ) {
      const key = { cwd: normalizeRepositoryPathsCacheKey(cwd), refName };
      const allowRemoteOfCurrent = options?.allowRemoteOfCurrent === true;
      const cacheKey = new BaseBranchCacheKey({ ...key, allowRemoteOfCurrent });
      const cached = yield* Cache.getOption(baseBranchCache, cacheKey);
      if (Option.isSome(cached)) {
        const inputsStamp = yield* readCurrentBaseBranchInputsStamp(cwd);
        if (inputsStamp !== null && inputsStamp === cached.value.inputsStamp) {
          return cached.value.base;
        }
        yield* Cache.invalidate(baseBranchCache, cacheKey);
      }
      const entry = yield* Cache.get(baseBranchCache, cacheKey);
      // A fallback forced by a failed remote lookup must not outlive the failure.
      if (entry.degraded || entry.inputsStamp === null) {
        yield* Cache.invalidate(baseBranchCache, cacheKey);
      } else if (!entry.dependsOnRemoteOfCurrent) {
        yield* Cache.set(
          baseBranchCache,
          new BaseBranchCacheKey({ ...key, allowRemoteOfCurrent: !allowRemoteOfCurrent }),
          entry,
        );
      }
      return entry.base;
    },
  );

  const computeAheadCountAgainstBase = Effect.fn("computeAheadCountAgainstBase")(function* (
    cwd: string,
    refName: string,
    head = "HEAD",
  ) {
    const base = yield* resolveBaseBranchForNoUpstream(cwd, refName);
    if (!base) {
      return 0;
    }

    const result = yield* executeGit(
      "GitVcsDriver.computeAheadCountAgainstBase",
      cwd,
      ["rev-list", "--count", "--end-of-options", `${base.comparisonRef}..${head}`],
      { allowNonZeroExit: true },
    );
    if (result.exitCode !== 0) {
      return 0;
    }

    const parsed = Number.parseInt(result.stdout.trim(), 10);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  });

  const readStatusDetailsRemote = Effect.fn("readStatusDetailsRemote")(function* (
    cwd: string,
    includeAheadOfDefault = true,
    requireDivergence = false,
  ) {
    const branchResult = yield* executeGitWithStableDiagnostics(
      "GitVcsDriver.statusDetailsRemote.branch",
      cwd,
      ["rev-parse", "--symbolic-full-name", "HEAD"],
      { allowNonZeroExit: true },
    ).pipe(
      Effect.catchTags({
        GitCommandError: (error) =>
          isMissingGitCwdError(error) ? Effect.succeed(null) : Effect.fail(error),
      }),
    );

    if (branchResult === null) {
      return NON_REPOSITORY_REMOTE_STATUS_DETAILS;
    }
    let branch: string | null;
    let headRef: string;
    if (branchResult.exitCode !== 0) {
      if (isNonRepositoryGitStderr(branchResult.stderr)) {
        return NON_REPOSITORY_REMOTE_STATUS_DETAILS;
      }
      if (!isUnbornHeadStderr(branchResult.stderr)) {
        return yield* new GitCommandError({
          ...gitCommandContext({
            operation: "GitVcsDriver.statusDetailsRemote.branch",
            cwd,
            args: ["rev-parse", "--symbolic-full-name", "HEAD"],
          }),
          detail: "Git branch lookup failed.",
          exitCode: branchResult.exitCode,
          stdoutLength: branchResult.stdout.length,
          stderrLength: branchResult.stderr.length,
        });
      }

      const branchValue = yield* runGitStdout(
        "GitVcsDriver.statusDetailsRemote.unbornBranch",
        cwd,
        ["symbolic-ref", "--quiet", "HEAD"],
      );
      branch = branchNameFromHeadRef(branchValue);
      // An unborn branch has no ref, so for-each-ref below cannot report its upstream.
      headRef = "";
    } else {
      branch = branchNameFromHeadRef(branchResult.stdout);
      headRef = trimAsciiWhitespace(branchResult.stdout);
    }
    // Name the branch read above, so a checkout that moves meanwhile cannot swap in another
    // branch's upstream or divergence. `<branch>@{upstream}` rejects a full ref.
    const statusBranch = headRef.startsWith("refs/heads/") && branch ? branch : undefined;
    const currentUpstreamRef = yield* readCurrentUpstreamRef(cwd, statusBranch);
    let upstreamRef = currentUpstreamRef;
    // Trimming a remote that starts with Unicode whitespace can leave a leading slash.
    if (currentUpstreamRef?.startsWith("/")) {
      upstreamRef = (yield* resolveCurrentUpstream(cwd, currentUpstreamRef))?.upstreamRef ?? null;
    }
    let aheadCount = 0;
    let behindCount = 0;

    if (upstreamRef) {
      const divergence = yield* executeGit(
        "GitVcsDriver.statusDetailsRemote.divergence",
        cwd,
        [
          "rev-list",
          "--left-right",
          "--count",
          statusBranch ? `${headRef}...${statusBranch}@{upstream}` : "HEAD...@{upstream}",
        ],
        { allowNonZeroExit: true },
      );
      if (divergence.exitCode === 0) {
        const [aheadRaw, behindRaw] = divergence.stdout.trim().split(/\s+/);
        const parsedAhead = Number.parseInt(aheadRaw ?? "0", 10);
        const parsedBehind = Number.parseInt(behindRaw ?? "0", 10);
        aheadCount = Number.isFinite(parsedAhead) ? Math.max(0, parsedAhead) : 0;
        behindCount = Number.isFinite(parsedBehind) ? Math.max(0, parsedBehind) : 0;
      } else if (requireDivergence) {
        return yield* new GitCommandError({
          ...gitCommandContext({
            operation: "GitVcsDriver.statusDetailsRemote.divergence",
            cwd,
            args: ["rev-list", "--left-right", "--count"],
          }),
          detail: `Could not compare ${branch ?? "HEAD"} with ${upstreamRef}.`,
          exitCode: divergence.exitCode,
          stdoutLength: divergence.stdout.length,
          stderrLength: divergence.stderr.length,
        });
      }
    } else if (branch) {
      aheadCount = yield* computeAheadCountAgainstBase(
        cwd,
        branch,
        statusBranch ? headRef : "HEAD",
      ).pipe(Effect.orElseSucceed(() => 0));
    }

    const hasPrimaryRemote = yield* hasAnyRemote(cwd);
    const defaultBranch = hasPrimaryRemote ? yield* resolvePrimaryDefaultBranchName(cwd) : null;
    const isDefaultBranch =
      branch !== null &&
      (branch === defaultBranch ||
        (defaultBranch === null && (branch === "main" || branch === "master")));
    const aheadOfDefaultCount =
      branch && !isDefaultBranch && includeAheadOfDefault
        ? upstreamRef === null
          ? aheadCount
          : yield* computeAheadCountAgainstBase(cwd, branch).pipe(Effect.orElseSucceed(() => 0))
        : 0;

    return {
      isRepo: true,
      hasPrimaryRemote,
      defaultBranch,
      isDefaultBranch,
      branch,
      upstreamRef,
      hasUpstream: upstreamRef !== null,
      aheadCount,
      behindCount,
      aheadOfDefaultCount,
    };
  });

  const encodeStatusInputs = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
  const readStatusInputs = Effect.fn("GitVcsDriver.readStatusInputs")(
    function* (cwd: string, branch: string | null) {
      const operation = "GitVcsDriver.readStatusInputs";
      const env = yield* HostProcess.Environment;
      if (env.GIT_REPLACE_REF_BASE || env.GIT_SHALLOW_FILE || env.GIT_GRAFT_FILE) return null;
      const [layout, config, remoteNames] = yield* Effect.all(
        [
          executeGit(operation, cwd, [
            "rev-parse",
            "--path-format=absolute",
            "--absolute-git-dir",
            "--git-common-dir",
            "--show-toplevel",
            "--git-path",
            "shallow",
            "--git-path",
            "info/grafts",
            ...(branch === null ? ["HEAD"] : []),
          ]),
          executeGit(operation, cwd, ["config", "--list", "-z"]),
          listRemoteNames(cwd),
        ],
        { concurrency: "unbounded" },
      );
      const oid = /^(?:[\da-f]{40}|[\da-f]{64})$/;
      const fields = layout.stdout.replace(/\n$/, "").split("\n");
      const [gitDir, commonDir, root, shallowPath, graftsPath, detachedOid] = fields;
      if (
        gitDir === undefined ||
        commonDir === undefined ||
        root === undefined ||
        shallowPath === undefined ||
        graftsPath === undefined ||
        layout.stdoutTruncated ||
        fields.length !== (branch === null ? 6 : 5) ||
        !fields.slice(0, 5).every(path.isAbsolute) ||
        (branch === null && !oid.test(detachedOid ?? "")) ||
        config.stdoutTruncated ||
        config.stdout.includes("\ufffd")
      )
        return null;
      const gitCommonDir = yield* fileSystem
        .realPath(commonDir)
        .pipe(Effect.orElseSucceed(() => path.normalize(commonDir)));
      const refsGeneration = currentListRefsGeneration(gitCommonDir);

      const branchPrefix = `branch.${branch}.`;
      const isCurrentBranchKey = (key: string) =>
        branch !== null && key.slice(0, key.lastIndexOf(".") + 1) === branchPrefix;
      const configRows = config.stdout.split("\0").map((row) => {
        const separator = row.indexOf("\n");
        return separator < 0
          ? ([row, ""] as const)
          : ([row.slice(0, separator), row.slice(separator + 1)] as const);
      });
      const branchConfig = new Map(configRows.filter(([key]) => isCurrentBranchKey(key)));
      const configValue = (key: string) => trimAsciiWhitespace(branchConfig.get(key) ?? "");
      const configuredBaseRef = configValue(`${branchPrefix}z3code-merge-base-ref`);
      const configuredBase =
        configValue(branchBaseConfigKey(branch ?? "")) ||
        configValue(legacyBranchBaseConfigKey(branch ?? ""));
      const explicitBase = configuredBaseRef || configuredBase || null;
      const isBranchRef = (ref: string) =>
        /^refs\/(?:heads|remotes)\/[^\s*?[\\\ufffd]+$/u.test(ref);
      // A same-named local branch changes the label for an explicitly recorded remote base.
      const explicitBaseAlias = configuredBaseRef?.startsWith("refs/remotes/")
        ? configuredBaseRef.replace(/^refs\/remotes\//, "refs/heads/")
        : null;
      const headRef = branch === null ? null : `refs/heads/${branch}`;
      const primaryRemote = remoteNames.includes("origin") ? "origin" : (remoteNames[0] ?? null);
      const primaryHead = primaryRemote === null ? null : `refs/remotes/${primaryRemote}/HEAD`;
      const upstreamRemote = branchConfig.get(`${branchPrefix}remote`);
      const mergeRef = branchConfig.get(`${branchPrefix}merge`);
      const expectedUpstream =
        upstreamRemote === "."
          ? mergeRef
          : upstreamRemote && mergeRef?.startsWith("refs/heads/")
            ? `refs/remotes/${upstreamRemote}/${mergeRef.slice("refs/heads/".length)}`
            : undefined;
      const candidates = DEFAULT_BASE_BRANCH_CANDIDATES.flatMap((name) => [
        `refs/heads/${name}`,
        ...(primaryRemote === null ? [] : [`refs/remotes/${primaryRemote}/${name}`]),
      ]);
      const refsRequested = new Set(
        [
          headRef,
          primaryHead,
          "refs/remotes/origin/HEAD",
          expectedUpstream,
          explicitBase,
          explicitBaseAlias,
          ...candidates,
        ].filter((ref): ref is string => ref != null && isBranchRef(ref)),
      );
      if (headRef !== null && !refsRequested.has(headRef)) return null;
      if (primaryHead !== null && !refsRequested.has(primaryHead)) return null;

      const readGraphFile = (file: string) =>
        fileSystem
          .readFileString(file)
          .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")));
      const [refs, shallow, grafts] = yield* Effect.all(
        [
          executeGit(
            operation,
            cwd,
            [
              "for-each-ref",
              "--format=%(refname)%00%(objectname)%00%(symref)%00%(upstream)%00%(upstream:track,nobracket)",
              "--",
              ...refsRequested,
              "refs/replace",
            ],
            { env: { LC_ALL: "C" }, maxOutputBytes: 64 * 1024 },
          ),
          readGraphFile(shallowPath),
          readGraphFile(graftsPath),
        ],
        { concurrency: "unbounded" },
      );
      if (refs.stdoutTruncated || refs.stderr.length > 0 || refs.stdout.includes("\ufffd"))
        return null;
      const byName = new Map(
        refs.stdout.split("\n").flatMap((row) => {
          const [name, commit, symref, upstream, tracking] = row.split("\0");
          return name &&
            commit &&
            symref !== undefined &&
            upstream !== undefined &&
            tracking !== undefined
            ? [[name, { commit, symref, upstream, tracking }] as const]
            : [];
        }),
      );
      if ([...byName.keys()].some((name) => name.startsWith("refs/replace/"))) return null;
      const exactOids = new Map<string, string | null>();
      const readRefOid = Effect.fnUntraced(function* (ref: string) {
        const listed = byName.get(ref);
        if (listed) return listed.commit;
        const previous = exactOids.get(ref);
        if (previous !== undefined) return previous;
        // Ref filters compare names literally. A loose ref can resolve under another
        // spelling on a case-insensitive filesystem.
        const result = yield* executeGit(operation, cwd, ["show-ref", "--verify", "--hash", ref], {
          allowNonZeroExit: true,
        });
        const output = trimAsciiWhitespace(result.stdout);
        const commit = result.exitCode === 0 && oid.test(output) ? output : null;
        exactOids.set(ref, commit);
        return commit;
      });

      const head = headRef === null ? undefined : byName.get(headRef);
      const headOid = detachedOid ?? head?.commit ?? null;
      if (head?.symref || (headRef && !head && (yield* readRefOid(headRef)))) return null;
      // An unborn branch has no ref, so for-each-ref cannot see the upstream that
      // `branch.<name>.remote` still names. The full read reports that upstream.
      if (headRef && !head && expectedUpstream !== undefined) return null;

      const readDefault = Effect.fnUntraced(function* (remote: string) {
        const row = byName.get(`refs/remotes/${remote}/HEAD`);
        return row
          ? parseDefaultBranchFromRemoteHeadRef(row.symref, remote)
          : yield* resolveDefaultBranchName(cwd, remote);
      });
      const primaryDefault = primaryRemote === null ? null : yield* readDefault(primaryRemote);
      if (
        primaryDefault?.startsWith("origin/") ||
        (primaryRemote !== null && primaryDefault?.startsWith(`${primaryRemote}/`))
      )
        return null;
      const defaultBranch =
        primaryRemote === null || primaryRemote === "origin"
          ? primaryDefault
          : ((yield* readDefault("origin")) ?? primaryDefault);
      const isDefaultBranch =
        branch !== null &&
        (branch === defaultBranch ||
          (defaultBranch === null &&
            DEFAULT_BASE_BRANCH_CANDIDATES.some((name) => name === branch)));
      if (head?.upstream && head.upstream !== expectedUpstream) return null;

      const upstreamName = head?.upstream ?? "";
      const upstream = head?.tracking === "gone" || !upstreamName ? null : byName.get(upstreamName);
      if (upstream === undefined) return null;
      // The full read resolves aliases and unusual refspec layouts with rev-parse.
      if (upstream?.symref) return null;
      const upstreamRef =
        upstream === null ? null : upstreamName.replace(/^refs\/(?:heads|remotes)\//, "");
      const tracking = head?.tracking ?? "";
      const counts = /^(?:ahead (\d+))?(?:, )?(?:behind (\d+))?$/.exec(tracking);
      if (upstreamRef !== null && counts === null) return null;
      const needsRemoteBase = upstreamRef === null || !isDefaultBranch;
      const baseFor = Effect.fnUntraced(function* (allowCurrent: boolean) {
        if (branch === null || headOid === null) return null;
        for (const name of [primaryDefault, ...DEFAULT_BASE_BRANCH_CANDIDATES]) {
          if (name === null || (name === branch && !allowCurrent)) continue;
          if (
            name === branch &&
            head?.upstream.startsWith("refs/remotes/") &&
            head.tracking !== "gone"
          ) {
            const commit = yield* readRefOid(head.upstream);
            if (commit !== null) return [head.upstream, commit] as const;
          }
          if (primaryRemote !== null) {
            const remote = `refs/remotes/${primaryRemote}/${name}`;
            const remoteHead =
              name === primaryDefault
                ? byName.get(`refs/remotes/${primaryRemote}/HEAD`)
                : undefined;
            const commit = remoteHead?.commit ?? (yield* readRefOid(remote));
            if (commit !== null) return [remote, commit] as const;
          }
          if (name !== branch) {
            const local = `refs/heads/${name}`;
            const commit = yield* readRefOid(local);
            if (commit !== null) return [local, commit] as const;
          }
        }
        return null;
      });

      let localBase: readonly [ref: string, commit: string, label?: string] | null;
      let remoteBase: string | null;
      const explicitOid =
        explicitBase !== null && isBranchRef(explicitBase) ? yield* readRefOid(explicitBase) : null;
      if (explicitBase !== null && explicitOid !== null) {
        localBase = [explicitBase, explicitOid];
        remoteBase = needsRemoteBase ? explicitBase : null;
      } else if (branch !== null && headOid !== null && explicitBase !== null) {
        // Short bases (including ones written by createWorktree) can resolve through
        // another branch's upstream before the default candidates are considered.
        const trace = { dependsOnRemoteOfCurrent: false, degraded: false };
        const selected = yield* findBaseBranchForNoUpstream(
          cwd,
          branch,
          { allowRemoteOfCurrent: true },
          trace,
        );
        const remote =
          needsRemoteBase && trace.dependsOnRemoteOfCurrent
            ? yield* findBaseBranchForNoUpstream(cwd, branch, undefined, trace)
            : selected;
        const selectedOid = selected === null ? null : yield* readRefOid(selected.comparisonRef);
        if (trace.degraded || (selected !== null && selectedOid === null)) return null;
        localBase =
          selected && selectedOid ? [selected.comparisonRef, selectedOid, selected.baseRef] : null;
        remoteBase = needsRemoteBase ? (remote?.comparisonRef ?? null) : null;
      } else {
        localBase = yield* baseFor(true);
        remoteBase = needsRemoteBase ? ((yield* baseFor(false))?.[0] ?? null) : null;
      }
      const stamp = yield* encodeStatusInputs([
        gitDir,
        root,
        branch,
        headOid,
        shallow,
        grafts,
        remoteNames,
        defaultBranch,
        localBase,
        explicitBaseAlias !== null && (yield* readRefOid(explicitBaseAlias)) !== null,
        configRows.filter(([key]) => !key.startsWith("branch.") || isCurrentBranchKey(key)),
      ]).pipe(Effect.flatMap(sha256Hex));
      return {
        stamp,
        remoteBase,
        gitCommonDir,
        refsGeneration,
        details: {
          isRepo: true,
          branch,
          hasPrimaryRemote: primaryRemote !== null,
          defaultBranch,
          isDefaultBranch,
          upstreamRef,
          hasUpstream: upstreamRef !== null,
          aheadCount: upstreamRef === null ? 0 : Number(counts?.[1] ?? 0),
          behindCount: upstreamRef === null ? 0 : Number(counts?.[2] ?? 0),
          aheadOfDefaultCount: 0,
        } satisfies GitVcsDriver.GitRemoteStatusDetails,
      };
    },
    Effect.orElseSucceed(() => null),
  );

  const readStatusPoll: GitVcsDriver.GitVcsDriver["Service"]["readStatusPoll"] = Effect.fn(
    "GitVcsDriver.readStatusPoll",
  )(
    function* (cwd, branch) {
      const inputs = yield* readStatusInputs(cwd, branch);
      if (inputs === null) return null;
      const { details, remoteBase } = inputs;
      const needsBaseCount =
        remoteBase !== null && (!details.hasUpstream || !details.isDefaultBranch);
      const baseAheadCount = needsBaseCount
        ? yield* executeGit(
            "GitVcsDriver.computeAheadCountAgainstBase",
            cwd,
            ["rev-list", "--count", "--end-of-options", `${remoteBase}..HEAD`],
            { allowNonZeroExit: true },
          ).pipe(Effect.map((result) => (result.exitCode === 0 ? Number(result.stdout.trim()) : 0)))
        : 0;
      return {
        inputStamp: inputs.stamp,
        inputStampAfterLookup: Effect.gen(function* () {
          if (currentListRefsGeneration(inputs.gitCommonDir) === inputs.refsGeneration) {
            return inputs.stamp;
          }
          return (yield* readStatusInputs(cwd, branch))?.stamp ?? null;
        }),
        refsGeneration: inputs.refsGeneration,
        details: {
          ...details,
          aheadCount: details.hasUpstream ? details.aheadCount : baseAheadCount,
          aheadOfDefaultCount: details.isDefaultBranch ? 0 : baseAheadCount,
        },
      };
    },
    Effect.orElseSucceed(() => null),
  );

  // Refresh a private copy so status reads can save stale stat data without holding index.lock
  // while Git re-hashes files. Hard links and byte-identical swaps can both wake the index watcher.
  let indexRefreshCopies = 0;
  const saveIndexRefresh = (cwd: string, indexPath: string) => {
    const stamp = (file: string) => {
      const { dev, ino, size, mtimeNs, ctimeNs } = NodeFS.statSync(file, { bigint: true });
      return { size, mtimeNs, key: `${dev}:${ino}:${size}:${mtimeNs}:${ctimeNs}` };
    };
    const saveFailed = (cause: unknown) =>
      new GitCommandError({
        operation: "GitVcsDriver.statusDetails.saveIndexRefresh",
        command: "swap refreshed index",
        cwd,
        detail: "Failed to save the refreshed index.",
        cause,
      });
    return Effect.acquireUseRelease(
      Effect.tryPromise({
        try: async () => {
          const original = stamp(indexPath);
          const copyPath = `${indexPath}.z3code-refresh-${process.pid}-${++indexRefreshCopies}`;
          await NodeFS.promises.copyFile(indexPath, copyPath, NodeFS.constants.COPYFILE_EXCL);
          return { copyPath, original };
        },
        catch: saveFailed,
      }),
      ({ copyPath, original }) =>
        Effect.gen(function* () {
          const copied = yield* Effect.try({
            try: () => {
              // A newer timestamp can make Git trust racily clean entries. Round down again
              // to whole seconds if the filesystem rounds the subsecond timestamp up.
              const mtime = Number(original.mtimeNs / 1000n) / 1e6;
              NodeFS.utimesSync(copyPath, mtime, mtime);
              const copied = stamp(copyPath);
              if (copied.mtimeNs <= original.mtimeNs) return copied;
              const seconds = Math.floor(mtime);
              NodeFS.utimesSync(copyPath, seconds, seconds);
              return stamp(copyPath);
            },
            catch: saveFailed,
          });
          if (copied.mtimeNs > original.mtimeNs) return;
          yield* executeGit(
            "GitVcsDriver.statusDetails.refreshIndex",
            cwd,
            [
              // fsmonitor stays off as in every workspace read; keep leaves the untracked cache alone.
              "-c",
              "core.fsmonitor=false",
              "-c",
              "core.untrackedCache=keep",
              // The real index keeps its shared index until the swap, which may not happen.
              "-c",
              "splitIndex.sharedIndexExpire=never",
              "update-index",
              "-q",
              "--ignore-submodules",
              "--refresh",
            ],
            { allowNonZeroExit: true, env: { GIT_INDEX_FILE: copyPath } },
          );
          const refreshed = yield* Effect.try({ try: () => stamp(copyPath), catch: saveFailed });
          // A size change can mean Git dropped an extension.
          if (refreshed.key === copied.key || refreshed.size !== original.size) return;
          const [refreshedBytes, currentBytes] = yield* Effect.all(
            [fileSystem.readFile(copyPath), fileSystem.readFile(indexPath)],
            { concurrency: 2 },
          );
          if (Buffer.from(refreshedBytes).equals(currentBytes)) return;
          yield* Effect.try({
            try: () => {
              const lockPath = `${indexPath}.lock`;
              const lock = NodeFS.openSync(lockPath, "wx");
              try {
                NodeFS.closeSync(lock);
                // Rename the file Git wrote to keep its timestamp and avoid a shared inode.
                if (stamp(indexPath).key === original.key) NodeFS.renameSync(copyPath, indexPath);
              } finally {
                NodeFS.rmSync(lockPath, { force: true });
              }
            },
            catch: saveFailed,
          });
        }),
      ({ copyPath }) => fileSystem.remove(copyPath, { force: true }).pipe(Effect.ignore),
    ).pipe(Effect.ignore({ log: "Debug" }));
  };

  const readStatusDetailsLocal = Effect.fn("readStatusDetailsLocal")(function* (
    cwd: string,
    options?: GitVcsDriver.GitLocalStatusOptions,
  ) {
    const includeDivergence = options?.includeDivergence !== false;
    const trackedOnly = yield* isThin(cwd);
    const untrackedFilesHidden =
      !trackedOnly &&
      untrackedFilesHiddenByConfig(
        yield* readConfigValue(cwd, "status.showUntrackedFiles").pipe(
          Effect.orElseSucceed(() => null),
        ),
      );
    const statusArgs = [
      ...WORKSPACE_GIT_HARDENED_CONFIG_ARGS,
      "status",
      "--porcelain=2",
      "--branch",
      "-z",
      ...(trackedOnly
        ? ["--untracked-files=no", "--ignore-submodules=untracked"]
        : untrackedFilesHidden
          ? ["--untracked-files=normal"]
          : []),
      ...(includeDivergence ? [] : ["--no-ahead-behind"]),
    ];
    const readPaths = (...args: string[]) =>
      executeGitWithStableDiagnostics(
        "GitVcsDriver.statusDetails.indexPath",
        cwd,
        ["rev-parse", ...args],
        { allowNonZeroExit: true },
      ).pipe(
        Effect.catchTags({
          GitCommandError: (error) =>
            isMissingGitCwdError(error) ? Effect.succeed(null) : Effect.fail(error),
        }),
      );
    const paths = yield* readPaths(
      "--path-format=absolute",
      "--git-path",
      "index",
      "--git-common-dir",
      "--show-toplevel",
    );
    if (paths === null || (paths.exitCode !== 0 && isNonRepositoryGitStderr(paths.stderr))) {
      return NON_REPOSITORY_STATUS_DETAILS;
    }
    // Older Git may echo the flag. Newlines in paths also require the separate lookups.
    const fields = paths.stdout.replace(/\n$/, "").split("\n");
    const [index, commonDir, root] =
      paths.exitCode === 0 && fields.length === 3 && fields.every(path.isAbsolute) ? fields : [];
    const indexResult = index === undefined ? yield* readPaths("--git-path", "index") : undefined;
    if (indexResult === null) return NON_REPOSITORY_STATUS_DETAILS;
    const indexPath =
      index ?? (indexResult?.exitCode === 0 ? indexResult.stdout.replace(/\n$/, "") : undefined);
    if (indexPath) {
      const lockPath = `${path.resolve(cwd, indexPath)}.lock`;
      const lockError = new GitCommandError({
        operation: "GitVcsDriver.statusDetails.indexPath",
        command: "git",
        cwd,
        detail: "Git index is locked. Status will resume when the index lock is removed.",
      });
      // Status can succeed while locked, repeatedly running LFS clean filters without caching.
      if (
        yield* fileSystem.exists(lockPath).pipe(
          Effect.mapError(
            (cause) =>
              new GitCommandError({
                ...lockError,
                detail: "Failed to check the Git index lock.",
                cause,
              }),
          ),
        )
      ) {
        return yield* lockError;
      }
    }
    const repositoryPaths =
      commonDir && root
        ? {
            gitCommonDir: yield* fileSystem
              .realPath(commonDir)
              .pipe(Effect.orElseSucceed(() => path.normalize(commonDir))),
            worktreeRoot: path.normalize(root),
          }
        : yield* resolveRepositoryPaths(cwd).pipe(
            Effect.catchTags({ GitCommandError: () => Effect.succeed(null) }),
          );
    const statusCacheKey = repositoryPaths?.gitCommonDir;
    const refsGeneration =
      statusCacheKey === undefined ? undefined : currentListRefsGeneration(statusCacheKey);
    const readStatus = executeGitWithStableDiagnostics(
      "GitVcsDriver.statusDetails.status",
      cwd,
      statusArgs,
      {
        allowNonZeroExit: true,
        maxOutputBytes: REVIEW_METADATA_MAX_OUTPUT_BYTES,
      },
    ).pipe(
      Effect.catchTags({
        GitCommandError: (error) =>
          isMissingGitCwdError(error) ? Effect.succeed(null) : Effect.fail(error),
      }),
    );
    // Porcelain diff rewrites indexes despite GIT_OPTIONAL_LOCKS=0; plumbing with -M preserves rename detection.
    const readNumstat = (ref: string) =>
      executeGitWithStableDiagnostics(
        "GitVcsDriver.statusDetails.numstat",
        cwd,
        [...WORKSPACE_GIT_HARDENED_CONFIG_ARGS, "diff-index", "-M", "--numstat", "-z", ref, "--"],
        { allowNonZeroExit: true, maxOutputBytes: REVIEW_METADATA_MAX_OUTPUT_BYTES },
      );
    // diff-index does not read status output, so both spawn together; a non-repository discards it.
    const [statusResult, numstatResult, [hasPrimaryRemote, defaultBranch]] = yield* Effect.all(
      [
        readStatus,
        readNumstat("HEAD").pipe(
          Effect.filterOrElse(
            (result) => result.exitCode === 0 || !isUnbornHeadStderr(result.stderr),
            () => Effect.flatMap(readEmptyTreeHash(cwd), readNumstat),
          ),
          Effect.flatMap((result) => {
            if (result.exitCode === 0) {
              return Effect.succeed(parseWorkingTreeNumstat(result.stdout));
            }
            return Effect.fail(
              new GitCommandError({
                ...gitCommandContext({
                  operation: "GitVcsDriver.statusDetails.numstat",
                  cwd,
                  args: ["diff-index", "-M", "--numstat", "-z", "HEAD", "--"],
                }),
                detail: "git diff-index HEAD --numstat failed.",
                exitCode: result.exitCode,
                stdoutLength: result.stdout.length,
                stderrLength: result.stderr.length,
              }),
            );
          }),
          Effect.result,
        ),
        (statusCacheKey
          ? Cache.get(primaryRemoteExistsCache, statusCacheKey)
          : listRemoteNames(cwd).pipe(Effect.map((remoteNames) => remoteNames.length > 0))
        ).pipe(
          Effect.orElseSucceed(() => false),
          Effect.flatMap((hasRemote) =>
            (hasRemote
              ? statusCacheKey
                ? Cache.get(defaultBranchCache, statusCacheKey)
                : resolvePrimaryDefaultBranchName(cwd)
              : Effect.succeed(null)
            ).pipe(
              Effect.orElseSucceed(() => null),
              Effect.map((defaultBranch) => [hasRemote, defaultBranch] as const),
            ),
          ),
        ),
        indexPath ? saveIndexRefresh(cwd, path.resolve(cwd, indexPath)) : Effect.void,
      ],
      { concurrency: "unbounded" },
    );
    if (statusResult === null) {
      return NON_REPOSITORY_STATUS_DETAILS;
    }

    if (statusResult.exitCode !== 0) {
      if (isNonRepositoryGitStderr(statusResult.stderr)) {
        return NON_REPOSITORY_STATUS_DETAILS;
      }
      return yield* new GitCommandError({
        ...gitCommandContext({
          operation: "GitVcsDriver.statusDetails.status",
          cwd,
          args: statusArgs,
        }),
        detail: "Git status failed.",
        exitCode: statusResult.exitCode,
        stdoutLength: statusResult.stdout.length,
        stderrLength: statusResult.stderr.length,
      });
    }

    const numstatEntries = yield* Effect.fromResult(numstatResult);
    const statusStdout = statusResult.stdout;

    let refName: string | null = null;
    let upstreamRef: string | null = null;
    // Git omits branch.ab when the upstream ref is gone, e.g. deleted after its PR merged,
    // and also for an unborn HEAD, which can still track a fetched upstream.
    let upstreamRefExists = false;
    let isUnbornHead = false;
    let aheadCount = 0;
    let behindCount = 0;
    let aheadOfDefaultCount = 0;
    let hasWorkingTreeChanges = false;
    const changedFilesWithoutNumstat = new Set<string>();

    const statusRecords = statusStdout.split("\0");
    for (let index = 0; index < statusRecords.length; index++) {
      const line = statusRecords[index]!;
      if (line === "# branch.oid (initial)") {
        isUnbornHead = true;
        continue;
      }
      if (line.startsWith("# branch.oid ")) {
        continue;
      }
      if (line.startsWith("# branch.head ")) {
        const value = trimAsciiWhitespace(line.slice("# branch.head ".length));
        // `(unknown)` is printed while HEAD names no resolvable branch, e.g. mid-`git clone`.
        refName = value === "(detached)" || value === "(unknown)" ? null : value;
        continue;
      }
      if (line.startsWith("# branch.upstream ")) {
        const value = trimAsciiWhitespace(line.slice("# branch.upstream ".length));
        upstreamRef = value.length > 0 ? value : null;
        continue;
      }
      if (line.startsWith("# branch.ab ")) {
        upstreamRefExists = true;
        if (includeDivergence) {
          const parsed = parseBranchAb(line.slice("# branch.ab ".length).trim());
          aheadCount = parsed.ahead;
          behindCount = parsed.behind;
        }
        continue;
      }
      if (line.length > 0 && !line.startsWith("#")) {
        hasWorkingTreeChanges = true;
        const pathValue = parsePorcelainPath(line);
        if (pathValue) {
          changedFilesWithoutNumstat.add(pathValue);
        }
        // A rename record is followed by its original path as a separate record. Listing it
        // keeps the deletion selectable when committing only some files.
        if (line.startsWith("2 ")) {
          const originalPath = statusRecords[++index];
          if (originalPath) changedFilesWithoutNumstat.add(originalPath);
        }
      }
    }

    if (commonDir && root && repositoryPaths?.worktreeRoot) {
      const { gitCommonDir, worktreeRoot } = repositoryPaths;
      const cacheKey = normalizeRepositoryPathsCacheKey(cwd);
      if (!(yield* Cache.has(repositoryPathsCache, cacheKey))) {
        const isAtRepositoryRoot = yield* fileSystem.realPath(cwd).pipe(
          Effect.map((physicalCwd) => path.relative(worktreeRoot, physicalCwd) === ""),
          Effect.orElseSucceed(() => undefined),
        );
        if (
          currentListRefsGeneration(gitCommonDir) === refsGeneration &&
          !(yield* Cache.has(repositoryPathsCache, cacheKey))
        ) {
          yield* Cache.set(repositoryPathsCache, cacheKey, {
            gitCommonDir,
            worktreeRoot,
            isAtRepositoryRoot,
          });
        }
      }
    }

    if (!upstreamRefExists && !isUnbornHead) upstreamRef = null;

    const isDefaultBranch =
      refName !== null &&
      (refName === defaultBranch ||
        (defaultBranch === null && (refName === "main" || refName === "master")));
    const needsFallbackAhead = includeDivergence && !upstreamRef && refName !== null;
    const needsAheadOfDefault = includeDivergence && refName !== null && !isDefaultBranch;

    const baseAheadCount =
      refName !== null && (needsFallbackAhead || needsAheadOfDefault)
        ? yield* computeAheadCountAgainstBase(cwd, refName).pipe(Effect.orElseSucceed(() => 0))
        : 0;

    if (needsFallbackAhead) {
      aheadCount = baseAheadCount;
      behindCount = 0;
    }
    if (needsAheadOfDefault) {
      aheadOfDefaultCount = baseAheadCount;
    }

    const fileStatMap = new Map<string, { insertions: number; deletions: number }>();
    for (const entry of numstatEntries) {
      const stat = fileStatMap.get(entry.path) ?? { insertions: 0, deletions: 0 };
      stat.insertions += entry.additions;
      stat.deletions += entry.deletions;
      fileStatMap.set(entry.path, stat);
    }

    let insertions = 0;
    let deletions = 0;
    const files = Array.from(fileStatMap.entries()).map(([filePath, stat]) => {
      insertions += stat.insertions;
      deletions += stat.deletions;
      return { path: filePath, insertions: stat.insertions, deletions: stat.deletions };
    });

    for (const filePath of changedFilesWithoutNumstat) {
      if (fileStatMap.has(filePath)) continue;
      files.push({ path: filePath, insertions: 0, deletions: 0 });
    }
    files.sort((a, b) => a.path.localeCompare(b.path));

    return {
      isRepo: true,
      hasOriginRemote: hasPrimaryRemote,
      isDefaultBranch,
      branch: refName,
      upstreamRef,
      hasWorkingTreeChanges,
      workingTree: {
        ...(repositoryPaths?.worktreeRoot ? { rootPath: repositoryPaths.worktreeRoot } : {}),
        files,
        insertions,
        deletions,
      },
      hasUpstream: upstreamRef !== null,
      aheadCount,
      behindCount,
      aheadOfDefaultCount,
    };
  });

  const statusDetailsLocal: GitVcsDriver.GitVcsDriver["Service"]["statusDetailsLocal"] = Effect.fn(
    "statusDetailsLocal",
  )(function* (cwd, options) {
    return yield* readStatusDetailsLocal(cwd, options);
  });

  const statusDetails: GitVcsDriver.GitVcsDriver["Service"]["statusDetails"] = Effect.fn(
    "statusDetails",
  )(function* (cwd) {
    return yield* readStatusDetailsLocal(cwd);
  });

  const statusDetailsRemote: GitVcsDriver.GitVcsDriver["Service"]["statusDetailsRemote"] =
    Effect.fn("statusDetailsRemote")(function* (cwd, options) {
      return yield* readStatusDetailsRemote(cwd, options?.includeAheadOfDefault !== false);
    });

  const status: GitVcsDriver.GitVcsDriver["Service"]["status"] = (input) =>
    statusDetails(input.cwd).pipe(
      Effect.map((details) => ({
        isRepo: details.isRepo,
        hasPrimaryRemote: details.hasOriginRemote,
        isDefaultRef: details.isDefaultBranch,
        refName: details.branch,
        hasWorkingTreeChanges: details.hasWorkingTreeChanges,
        workingTree: details.workingTree,
        hasUpstream: details.hasUpstream,
        aheadCount: details.aheadCount,
        behindCount: details.behindCount,
        aheadOfDefaultCount: details.aheadOfDefaultCount,
      })),
    );
  const readEmptyTreeHash = Effect.fn("readEmptyTreeHash")(function* (cwd: string) {
    const stdout = yield* runGitStdout("GitVcsDriver.statusDetails.emptyTree", cwd, [
      "hash-object",
      "-t",
      "tree",
      (yield* HostProcess.Platform) === "win32" ? "NUL" : "/dev/null",
    ]);
    return stdout.trim();
  });

  const readConfigValue: GitVcsDriver.GitVcsDriver["Service"]["readConfigValue"] = (cwd, key) =>
    runGitStdout("GitVcsDriver.readConfigValue", cwd, ["config", "--get", key], true).pipe(
      Effect.map(trimAsciiWhitespace),
      Effect.map((trimmed) => (trimmed.length > 0 ? trimmed : null)),
    );

  // Git never waits for .git/config.lock, and git run outside z3code, such as an agent's, can hold it.
  // Only writes that are safe to repeat retry.
  const retryWhileConfigLocked = <A>(effect: Effect.Effect<A, GitCommandError>) =>
    effect.pipe(
      Effect.retry({
        while: (error) => error.reason === "config_locked",
        times: 10,
        schedule: Schedule.spaced("50 millis"),
      }),
    );

  const writeConfigValue = Effect.fn("writeConfigValue")(function* (
    input: GitVcsDriver.GitWriteConfigValueInput,
  ) {
    yield* executeGitWithStableDiagnostics(
      "GitVcsDriver.writeConfigValue",
      input.cwd,
      ["config", input.key, input.value],
      { writesSharedConfig: true },
    ).pipe(retryWhileConfigLocked);
  });

  // `git branch` writes a remote start point's upstream itself and fails outright if the
  // config is locked, so tracking is recorded afterwards by a write that retries.
  const createBranchAt = Effect.fn("createBranchAt")(function* (
    operation: string,
    input: GitVcsDriver.GitCreateBranchInput,
    fallbackErrorDetail: string,
  ) {
    // `git branch` does not read a lone - as the previous checkout.
    const startPoint = input.startPoint === "-" ? "@{-1}" : input.startPoint;
    yield* executeGitWithStableDiagnostics(
      operation,
      input.cwd,
      ["branch", "--no-track", "--", input.branch, startPoint],
      { fallbackErrorDetail },
    );
    const startRef = yield* executeGit(
      `${operation}.resolveStartPoint`,
      input.cwd,
      ["rev-parse", "--symbolic-full-name", startPoint],
      { allowNonZeroExit: true },
    ).pipe(
      Effect.map((result) => (result.exitCode === 0 ? trimAsciiWhitespace(result.stdout) : "")),
    );
    if (!startRef.startsWith("refs/remotes/")) return;
    yield* executeGitWithStableDiagnostics(
      `${operation}.track`,
      input.cwd,
      ["branch", `--set-upstream-to=${startRef}`, "--", input.branch],
      { writesSharedConfig: true },
    ).pipe(
      retryWhileConfigLocked,
      Effect.catch((cause) =>
        Effect.logWarning("created the branch without tracking its start point", { cause }),
      ),
    );
  });

  const createBranch: GitVcsDriver.GitVcsDriver["Service"]["createBranch"] = Effect.fn(
    "createBranch",
  )(function* (input) {
    yield* refuseOptionLikeRefName("GitVcsDriver.createBranch", input.cwd, input.startPoint);
    yield* createBranchAt("GitVcsDriver.createBranch", input, "git branch create failed");
  });

  const readBranchBase = Effect.fn("GitVcsDriver.readBranchBase")(function* (
    cwd: string,
    branch: string,
  ) {
    const base = yield* readConfigValue(cwd, branchBaseConfigKey(branch));
    return base ?? (yield* readConfigValue(cwd, legacyBranchBaseConfigKey(branch)));
  });

  const resolveBranchBase = Effect.fn("GitVcsDriver.resolveBranchBase")(function* (
    cwd: string,
    refName: string,
  ) {
    const result = yield* executeGitWithStableDiagnostics(
      "GitVcsDriver.resolveBranchName.resolveRef",
      cwd,
      ["rev-parse", "--symbolic-full-name", "--verify", "--end-of-options", refName],
      { allowNonZeroExit: true },
    );
    if (result.exitCode !== 0) {
      // Outside a repository there are no remotes; HEAD/@ and full refs cannot resolve via
      // `refs/remotes/<remote>/<refName>` (and `refs/remotes/<remote>/HEAD` is a symref).
      if (
        isNonRepositoryGitStderr(result.stderr) ||
        refName === "HEAD" ||
        refName === "@" ||
        refName.startsWith("refs/")
      ) {
        return null;
      }
      const remoteName = yield* findPrimaryRemoteName(cwd).pipe(Effect.orElseSucceed(() => null));
      return remoteName && (yield* remoteBranchExists({ cwd, remoteName, refName }))
        ? { baseRef: `refs/remotes/${remoteName}/${refName}`, branchName: refName }
        : null;
    }
    const ref = trimAsciiWhitespace(result.stdout);
    if (ref.startsWith("refs/heads/")) {
      const branchName = ref.slice("refs/heads/".length);
      return { baseRef: ref, branchName };
    }
    if (!ref.startsWith("refs/remotes/")) return null;
    const remoteNames = yield* listRemoteNames(cwd);
    const remoteRef = parseRemoteRefWithRemoteNames(
      ref.slice("refs/remotes/".length),
      remoteNames.toSorted((left, right) => right.length - left.length),
    );
    return remoteRef ? { baseRef: ref, branchName: remoteRef.branchName } : null;
  });

  const resolveBranchName = Effect.fn("GitVcsDriver.resolveBranchName")(function* (
    cwd: string,
    refName: string,
  ) {
    const base = yield* resolveBranchBase(cwd, refName);
    return base?.branchName ?? null;
  });

  const readGitRefsSnapshot = Effect.fn("readGitRefsSnapshot")(function* (gitCommonDir: string) {
    const fetchCwd =
      path.basename(gitCommonDir) === ".git" ? path.dirname(gitCommonDir) : gitCommonDir;
    const gitDirArgs = ["--git-dir", gitCommonDir] as const;
    // Read occupancy first so a concurrent worktree addition changes the cached stamp.
    const worktrees = yield* Cache.get(worktreeBranchPathsCache, gitCommonDir);
    const [refsResult, defaultRefResult, remoteNamesResult] = yield* Effect.all(
      [
        executeGitWithStableDiagnostics(
          "GitVcsDriver.listRefs.snapshotRefs",
          fetchCwd,
          [
            ...gitDirArgs,
            "for-each-ref",
            "--format=%(refname)%09%(committerdate:unix)%09%(symref)%09%(upstream)",
            "refs/heads",
            "refs/remotes",
          ],
          {
            timeoutMs: 30_000,
            maxOutputBytes: 16 * 1024 * 1024,
            fallbackErrorDetail: "Git ref snapshot enumeration failed.",
          },
        ),
        executeGit(
          "GitVcsDriver.listRefs.defaultRef",
          fetchCwd,
          [
            ...gitDirArgs,
            "rev-parse",
            "--verify",
            "--quiet",
            "--symbolic-full-name",
            "refs/remotes/origin/HEAD",
          ],
          {
            timeoutMs: 5_000,
            allowNonZeroExit: true,
          },
        ),
        executeGit("GitVcsDriver.listRefs.remoteNames", fetchCwd, [...gitDirArgs, "remote"], {
          timeoutMs: 5_000,
          allowNonZeroExit: true,
        }),
      ],
      { concurrency: 2 },
    );

    const remoteNamesInGitOrder =
      remoteNamesResult.exitCode === 0 ? parseRemoteNamesInGitOrder(remoteNamesResult.stdout) : [];
    const remoteNames =
      remoteNamesResult.exitCode === 0 ? parseRemoteNames(remoteNamesResult.stdout) : [];
    if (remoteNamesResult.exitCode !== 0 && remoteNamesResult.stderr.trim().length > 0) {
      yield* Effect.logWarning(
        `GitVcsDriver.listRefs: remote name lookup returned code ${remoteNamesResult.exitCode} for ${gitCommonDir}: ${remoteNamesResult.stderr.trim()}. Falling back to an empty remote name list.`,
      );
    }
    const originDefaultBranch =
      defaultRefResult.exitCode === 0
        ? parseDefaultBranchFromRemoteHeadRef(defaultRefResult.stdout, "origin")
        : null;
    // Same fallback as resolvePrimaryDefaultBranchName: without an origin, the first remote is primary.
    const [firstRemoteName] = remoteNamesInGitOrder;
    const fallbackRemoteName =
      originDefaultBranch === null &&
      firstRemoteName !== undefined &&
      !remoteNamesInGitOrder.includes("origin")
        ? firstRemoteName
        : null;
    const defaultBranch =
      fallbackRemoteName === null
        ? originDefaultBranch
        : yield* resolveDefaultBranchName(fetchCwd, fallbackRemoteName, gitDirArgs);
    const defaultRemoteName = fallbackRemoteName ?? "origin";
    const localBranches: Array<{ readonly ref: VcsRef; readonly lastCommit: number }> = [];
    const remoteBranches: Array<{ readonly ref: VcsRef; readonly lastCommit: number }> = [];

    for (const line of refsResult.stdout.split("\n")) {
      if (line.length === 0) continue;
      const [fullRefName, lastCommitRaw, symbolicTarget, upstreamRef] = line.split("\t");
      if (!fullRefName || symbolicTarget) continue;
      const parsedLastCommit = Number.parseInt(lastCommitRaw ?? "0", 10);
      const lastCommit = Number.isFinite(parsedLastCommit) ? parsedLastCommit : 0;

      if (fullRefName.startsWith("refs/heads/")) {
        const name = fullRefName.slice("refs/heads/".length);
        localBranches.push({
          ref: {
            name,
            current: false,
            isRemote: false,
            isDefault: name === defaultBranch,
            worktreePath: worktrees?.paths.get(name) ?? null,
            ...(upstreamRef ? { upstreamRef } : {}),
          },
          lastCommit,
        });
        continue;
      }
      if (!fullRefName.startsWith("refs/remotes/")) continue;

      const name = fullRefName.slice("refs/remotes/".length);
      const parsedRemoteRef = parseRemoteRefWithRemoteNames(name, remoteNames);
      const remoteBranch: VcsRef = {
        name,
        current: false,
        isRemote: true,
        isDefault:
          defaultBranch !== null &&
          parsedRemoteRef?.remoteName === defaultRemoteName &&
          parsedRemoteRef.branchName === defaultBranch,
        worktreePath: null,
        ...(parsedRemoteRef ? { remoteName: parsedRemoteRef.remoteName } : {}),
      };
      remoteBranches.push({ ref: remoteBranch, lastCommit });
    }

    const byRecencyThenName = (
      left: { readonly ref: VcsRef; readonly lastCommit: number },
      right: { readonly ref: VcsRef; readonly lastCommit: number },
    ) =>
      left.lastCommit !== right.lastCommit
        ? right.lastCommit - left.lastCommit
        : left.ref.name.localeCompare(right.ref.name);

    return {
      defaultBranch,
      localBranches: localBranches.toSorted(byRecencyThenName).map(({ ref }) => ref),
      remoteBranches: remoteBranches.toSorted(byRecencyThenName).map(({ ref }) => ref),
      hasPrimaryRemote: remoteNames.length > 0,
      worktreeStamp: worktrees?.stamp ?? null,
    } satisfies GitRefsSnapshot;
  });

  const listRefsEpochByCommonDir = new Map<string, number>();
  let listRefsEpochSequence = 0;
  const bumpListRefsEpoch = (gitCommonDir: string): number => {
    const nextEpoch = ++listRefsEpochSequence;
    listRefsEpochByCommonDir.delete(gitCommonDir);
    listRefsEpochByCommonDir.set(gitCommonDir, nextEpoch);
    if (listRefsEpochByCommonDir.size > LIST_REFS_SNAPSHOT_CACHE_CAPACITY) {
      const oldestKey = listRefsEpochByCommonDir.keys().next().value;
      if (oldestKey !== undefined) {
        listRefsEpochByCommonDir.delete(oldestKey);
      }
    }
    return nextEpoch;
  };
  const listRefsGenerationByCommonDir = new Map<string, number>();
  let listRefsGenerationSequence = 0;
  const setListRefsGeneration = (gitCommonDir: string, generation: number): number => {
    listRefsGenerationByCommonDir.delete(gitCommonDir);
    listRefsGenerationByCommonDir.set(gitCommonDir, generation);
    if (listRefsGenerationByCommonDir.size > LIST_REFS_SNAPSHOT_CACHE_CAPACITY) {
      const oldestKey = listRefsGenerationByCommonDir.keys().next().value;
      if (oldestKey !== undefined) {
        listRefsGenerationByCommonDir.delete(oldestKey);
      }
    }
    return generation;
  };
  const currentListRefsGeneration = (gitCommonDir: string): number => {
    const current = listRefsGenerationByCommonDir.get(gitCommonDir);
    return current === undefined
      ? setListRefsGeneration(gitCommonDir, ++listRefsGenerationSequence)
      : setListRefsGeneration(gitCommonDir, current);
  };
  const bumpListRefsGeneration = (gitCommonDir: string): number =>
    setListRefsGeneration(gitCommonDir, ++listRefsGenerationSequence);
  const listRefsSnapshotCache = yield* Cache.makeWith(
    (cacheKey: GitRefsSnapshotCacheKey) => readGitRefsSnapshot(cacheKey.gitCommonDir),
    {
      capacity: LIST_REFS_SNAPSHOT_CACHE_CAPACITY,
      timeToLive: (exit) => (Exit.isSuccess(exit) ? LIST_REFS_SNAPSHOT_CACHE_TTL : Duration.zero),
    },
  );
  // Readers only ask for the current epoch and Cache expires entries lazily, so a superseded
  // snapshot (megabytes in a repository with many remote branches) would stay until evicted.
  const advanceListRefsEpoch = Effect.fn("GitVcsDriver.advanceListRefsEpoch")(function* (
    gitCommonDir: string,
  ) {
    const previous = listRefsEpochByCommonDir.get(gitCommonDir);
    const epoch = bumpListRefsEpoch(gitCommonDir);
    if (previous !== undefined) {
      yield* Cache.invalidate(
        listRefsSnapshotCache,
        new GitRefsSnapshotCacheKey({ gitCommonDir, epoch: previous }),
      );
    }
    return epoch;
  });
  const listRefsRefreshSnapshotCache = yield* Cache.makeWith(
    (cacheKey: GitRefsRefreshCacheKey) =>
      advanceListRefsEpoch(cacheKey.gitCommonDir).pipe(
        Effect.flatMap((epoch) =>
          Cache.get(
            listRefsSnapshotCache,
            new GitRefsSnapshotCacheKey({ gitCommonDir: cacheKey.gitCommonDir, epoch }),
          ),
        ),
      ),
    {
      capacity: LIST_REFS_SNAPSHOT_CACHE_CAPACITY,
      timeToLive: (exit) =>
        Exit.isSuccess(exit) ? LIST_REFS_REFRESH_COALESCE_TTL : LIST_REFS_REFRESH_FAILURE_COOLDOWN,
    },
  );
  const invalidateListRefsSnapshots = Effect.fn("GitVcsDriver.invalidateListRefsSnapshots")(
    function* (gitCommonDir: string, generation: number) {
      bumpListRefsGeneration(gitCommonDir);
      yield* advanceListRefsEpoch(gitCommonDir);
      yield* Cache.invalidate(
        listRefsRefreshSnapshotCache,
        new GitRefsRefreshCacheKey({ gitCommonDir, generation }),
      );
    },
  );
  const resolveListRefsSnapshot = Effect.fn("resolveListRefsSnapshot")(function* (
    gitCommonDir: string,
    refresh: boolean,
  ) {
    while (true) {
      const generation = currentListRefsGeneration(gitCommonDir);
      const currentEpoch = listRefsEpochByCommonDir.get(gitCommonDir);
      if (refresh || currentEpoch === undefined) {
        const key = new GitRefsRefreshCacheKey({ gitCommonDir, generation });
        const cached = yield* Cache.getOption(listRefsRefreshSnapshotCache, key);
        if (Option.isNone(cached)) {
          const snapshot = yield* Cache.get(listRefsRefreshSnapshotCache, key);
          if (currentListRefsGeneration(gitCommonDir) === generation) return snapshot;
          continue;
        }
        // A joined load may have read occupancy before this refresh was requested.
        const worktrees = yield* Cache.get(worktreeBranchPathsCache, gitCommonDir).pipe(
          Effect.orElseSucceed(() => null),
        );
        if (currentListRefsGeneration(gitCommonDir) !== generation) continue;
        if (worktrees === null || cached.value.worktreeStamp === worktrees.stamp)
          return cached.value;
        yield* invalidateListRefsSnapshots(gitCommonDir, generation);
        continue;
      }
      const snapshot = yield* Cache.get(
        listRefsSnapshotCache,
        new GitRefsSnapshotCacheKey({ gitCommonDir, epoch: currentEpoch }),
      );
      if (currentListRefsGeneration(gitCommonDir) === generation) {
        return snapshot;
      }
    }
  });
  const invalidateListRefsSnapshot = Effect.fn("invalidateListRefsSnapshot")(function* (
    cwd: string,
    gitCommonDir?: string | null,
  ) {
    const repositoryPathsCacheKey = normalizeRepositoryPathsCacheKey(cwd);
    const commonDir =
      gitCommonDir === undefined
        ? (yield* Cache.get(repositoryPathsCache, repositoryPathsCacheKey))?.gitCommonDir
        : gitCommonDir;
    if (commonDir == null) return;
    yield* invalidateListRefsSnapshots(commonDir, currentListRefsGeneration(commonDir));
    yield* Cache.invalidate(repositoryPathsRefreshCache, repositoryPathsCacheKey);
    yield* Cache.invalidate(repositoryPathsCache, repositoryPathsCacheKey);
  });

  // Single-flight only: concurrent ref lists share one read, and none outlives a checkout.
  const listRefsCurrentBranchCache = yield* Cache.makeWith(
    (cwd: string) => readCurrentBranch("GitVcsDriver.listRefs.currentBranch", cwd),
    { capacity: REPOSITORY_PATHS_CACHE_CAPACITY, timeToLive: () => Duration.zero },
  );

  const listRefs: GitVcsDriver.GitVcsDriver["Service"]["listRefs"] = Effect.fn("listRefs")(
    function* (input) {
      const repositoryPaths = yield* resolveRepositoryPaths(input.cwd, input.refresh === true).pipe(
        Effect.catchTags({
          GitCommandError: (error) =>
            isMissingGitCwdError(error) ? Effect.succeed(null) : Effect.fail(error),
        }),
      );
      if (repositoryPaths === null) {
        return {
          refs: [],
          isRepo: false,
          hasPrimaryRemote: false,
          nextCursor: null,
          totalCount: 0,
        };
      }

      // Both caches outlive a checkout made outside z3code, so this checkout's branch is read
      // on every call and replaces whatever the cached snapshot claims for it.
      const [snapshot, currentBranch] = yield* Effect.all(
        [
          resolveListRefsSnapshot(repositoryPaths.gitCommonDir, input.refresh === true),
          Cache.get(listRefsCurrentBranchCache, normalizeRepositoryPathsCacheKey(input.cwd)).pipe(
            Effect.orElseSucceed(() => null),
          ),
        ],
        { concurrency: 2 },
      );
      const { worktreeRoot } = repositoryPaths;
      // The snapshot misses a branch created outside z3code until it refreshes. An unborn HEAD
      // names a branch with no ref yet, so the ref must exist before it is listed.
      const currentBranchUnlisted =
        currentBranch !== null && !snapshot.localBranches.some((ref) => ref.name === currentBranch);
      const unlistedCurrentBranch: ReadonlyArray<VcsRef> =
        currentBranchUnlisted &&
        (yield* branchExists(input.cwd, currentBranch).pipe(Effect.orElseSucceed(() => false)))
          ? [
              {
                name: currentBranch,
                current: true,
                isRemote: false,
                isDefault: currentBranch === snapshot.defaultBranch,
                worktreePath: worktreeRoot,
              },
            ]
          : [];
      // A refresh coalesces into a snapshot that still misses a branch created outside z3code
      // without a checkout, so a refreshed query reads its exact name from Git.
      const queriedName = input.refresh === true ? input.query : undefined;
      const unlistedQueriedBranch: ReadonlyArray<VcsRef> =
        queriedName !== undefined &&
        queriedName !== currentBranch &&
        !snapshot.localBranches.some((ref) => ref.name === queriedName) &&
        (yield* branchExists(input.cwd, queriedName).pipe(Effect.orElseSucceed(() => false)))
          ? [
              {
                name: queriedName,
                current: false,
                isRemote: false,
                isDefault: queriedName === snapshot.defaultBranch,
                worktreePath: null,
              },
            ]
          : [];
      const listedBranches = snapshot.localBranches.map((ref) => {
        const current = ref.name === currentBranch;
        return {
          ...ref,
          worktreePath:
            worktreeRoot === null
              ? ref.worktreePath
              : current
                ? worktreeRoot
                : ref.worktreePath === worktreeRoot
                  ? null
                  : ref.worktreePath,
          current,
        };
      });
      const localBranches = [...unlistedCurrentBranch, ...unlistedQueriedBranch, ...listedBranches];
      const localNames = new Set(localBranches.map((ref) => ref.name));
      // A mixed list follows checkout's precedence for ambiguous short names.
      const remoteBranches =
        input.includeMatchingRemoteRefs || input.refKind === "remote"
          ? snapshot.remoteBranches
          : snapshot.remoteBranches.filter((ref) => !localNames.has(ref.name));
      const combinedBranches = input.includeMatchingRemoteRefs
        ? [...localBranches, ...remoteBranches]
        : dedupeRemoteBranchesWithLocalMatches([...localBranches, ...remoteBranches]);
      const allBranches = combinedBranches.toSorted((left, right) => {
        const leftPriority = left.current ? 0 : left.isDefault ? 1 : 2;
        const rightPriority = right.current ? 0 : right.isDefault ? 1 : 2;
        return leftPriority - rightPriority;
      });
      const branchesForKind =
        input.refKind === "local"
          ? allBranches.filter((ref) => !ref.isRemote)
          : input.refKind === "remote"
            ? allBranches.filter((ref) => ref.isRemote)
            : allBranches;
      const refs = paginateBranches({
        refs: filterBranchesForListQuery(branchesForKind, input.query),
        cursor: input.cursor,
        limit: input.limit,
      });

      return {
        ...(repositoryPaths.isAtRepositoryRoot === undefined
          ? {}
          : { isAtRepositoryRoot: repositoryPaths.isAtRepositoryRoot }),
        refs: [...refs.refs],
        isRepo: true,
        hasPrimaryRemote: snapshot.hasPrimaryRemote,
        nextCursor: refs.nextCursor,
        totalCount: refs.totalCount,
      };
    },
  );

  // A new worktree has no files yet, so z3code.json and its pattern file come from the ref itself.
  const readWorktreeSparsePatterns = Effect.fn("readWorktreeSparsePatterns")(function* (
    cwd: string,
    refName: string,
  ) {
    // `git show` does not read a lone - as the previous checkout either.
    const ref = refName === "-" ? "@{-1}" : refName;
    const readSettings = (name: string) =>
      executeGit("GitVcsDriver.createWorktree.readProjectFile", cwd, ["show", `${ref}:${name}`], {
        allowNonZeroExit: true,
      });
    const primary = yield* readSettings(T3_PROJECT_FILE_NAME);
    const projectFile =
      primary.exitCode === 0 ? primary : yield* readSettings(LEGACY_PROJECT_FILE_NAME);
    if (projectFile.exitCode !== 0) return null;
    const file = parseT3ProjectFile(projectFile.stdout);
    if (file === null) {
      yield* Effect.logWarning("z3code.json is invalid; checking out the full worktree", {
        cwd,
        ref,
      });
      return null;
    }
    if (file.worktreeSparsePatternsPath === undefined) return null;
    // Git reads <ref>:./path from the working directory, so keep the path repository-relative.
    const patternsPath = file.worktreeSparsePatternsPath.replace(/^(?:\.\/)+/, "");
    const patterns = patternsPath.split("/").includes("..")
      ? null
      : yield* executeGit(
          "GitVcsDriver.createWorktree.readSparsePatterns",
          cwd,
          ["cat-file", "blob", `${ref}:${patternsPath}`],
          { allowNonZeroExit: true },
        );
    if (patterns === null || patterns.exitCode !== 0) {
      return yield* new GitCommandError({
        operation: "GitVcsDriver.createWorktree",
        command: "git worktree add",
        cwd,
        detail: `z3code.json names the sparse-checkout pattern file "${file.worktreeSparsePatternsPath}", which is not a file in ${refName}.`,
      });
    }
    return patterns.stdout;
  });

  // A checkout stamps most files in the second it writes the index, and Git re-reads every file
  // stamped in the index's own second or later ("racily clean") on each status, diff and add.
  // z3code's own git calls never rewrite a worktree's index, so refresh it once.
  const refreshNewWorktreeIndex = Effect.fn("refreshNewWorktreeIndex")(function* (
    worktreePath: string,
    beforeReturning: boolean,
  ) {
    const indexPath = path.resolve(
      worktreePath,
      (yield* runGitStdout("GitVcsDriver.createWorktree.indexPath", worktreePath, [
        "rev-parse",
        "--git-path",
        "index",
      ])).trim(),
    );
    const indexSecond = fileSystem.stat(indexPath).pipe(
      Effect.map(({ mtime }) => Option.map(mtime, (date) => Math.floor(date.getTime() / 1000))),
      Effect.orElseSucceed(() => Option.none<number>()),
    );
    // Older Git (such as 2.30) skips the write when racy entries merely check out clean.
    // A refresh re-reads every checked-out file, so allow five minutes outside shared permits.
    const refresh = (env?: NodeJS.ProcessEnv) =>
      runGit(
        "GitVcsDriver.createWorktree.refreshIndex",
        worktreePath,
        ["update-index", "-q", "--refresh", "--force-write-index"],
        { timeoutMs: WORKTREE_INDEX_REFRESH_TIMEOUT_MS, env },
      );
    const checkoutSecond = yield* indexSecond;
    yield* refresh();
    const refreshedSecond = yield* indexSecond;
    if (
      Option.isNone(checkoutSecond) ||
      Option.isNone(refreshedSecond) ||
      refreshedSecond.value > checkoutSecond.value
    ) {
      return;
    }
    // The refresh finished within the checkout's second, so its index is just as racy. Wait that
    // second out (file timestamps can trail the clock by a kernel tick) and refresh again. Two
    // seconds or more means this clock does not match the file timestamps, as on a share stamped
    // by another machine, so it cannot say when that second ends.
    const checkoutTime = checkoutSecond.value;
    const delay = (checkoutTime + 1) * 1000 + 50 - (yield* Clock.currentTimeMillis);
    if (delay >= 2_000) return;
    if (delay <= 0) return yield* refresh();
    if (beforeReturning) {
      yield* Effect.sleep(Duration.millis(delay));
      return yield* refresh();
    }
    // Waiting here would hold up the thread's agent, and refreshing in place later would hold the
    // index lock while its setup script and agent run Git. So refresh a copy in the background and
    // take the lock only to swap it in, unless Git holds it or the index changed since the copy.
    const copyPath = `${indexPath}.z3code-refresh`;
    const lockPath = `${indexPath}.lock`;
    const stamp = () => {
      const info = NodeFS.statSync(indexPath);
      return `${info.size}:${info.ino}:${info.mtimeMs}`;
    };
    const swapFailed = (cause: unknown) =>
      new GitCommandError({
        operation: "GitVcsDriver.createWorktree.swapRefreshedIndex",
        command: "swap refreshed index",
        cwd: worktreePath,
        detail: "Failed to swap the refreshed worktree index.",
        cause,
      });
    yield* Effect.gen(function* () {
      yield* Effect.sleep(Duration.millis(delay));
      const copied = yield* Effect.try({ try: stamp, catch: swapFailed });
      yield* fileSystem.copyFile(indexPath, copyPath);
      // Keep the checkout's timestamp so this refresh still re-reads the files stamped in it.
      yield* fileSystem.utimes(copyPath, checkoutTime, checkoutTime);
      yield* refresh({ GIT_INDEX_FILE: copyPath });
      // Synchronous, so a busy event loop cannot stretch the time a Git command finds the lock.
      // link fails when the lock exists; once it is ours, release it on any failure.
      yield* Effect.try({
        try: () => {
          NodeFS.linkSync(copyPath, lockPath);
          try {
            if (stamp() === copied) NodeFS.renameSync(lockPath, indexPath);
            else NodeFS.rmSync(lockPath);
          } catch (cause) {
            NodeFS.rmSync(lockPath, { force: true });
            throw cause;
          }
        },
        catch: swapFailed,
      });
    }).pipe(
      Effect.ensuring(fileSystem.remove(copyPath).pipe(Effect.ignore)),
      Effect.ignore({ log: "Debug" }),
      FiberMap.run(indexRefreshes, path.resolve(worktreePath)),
    );
  });

  // Git writes the lock reason during registration, before checkout or user hooks can run.
  const releaseWorktreeRegistration = Effect.fn("releaseWorktreeRegistration")(function* (
    cwd: string,
    resolveCommonDir: ReturnType<typeof readGitCommonDir>,
    reason: string,
    remove: boolean,
  ) {
    const commonDir = yield* resolveCommonDir;
    if (commonDir === null) return;
    const registrations = path.join(commonDir, "worktrees");
    const entries = yield* fileSystem.readDirectory(registrations).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed([]),
      ),
    );
    for (const entry of entries) {
      const adminDir = path.join(registrations, entry);
      const locked = yield* fileSystem
        .readFileString(path.join(adminDir, "locked"))
        .pipe(Effect.orElseSucceed(() => ""));
      if (locked.replace(/\r?\n$/, "") !== reason) continue;
      // gitdir can be relative to the registration with worktree.useRelativePaths enabled.
      const gitdir = yield* fileSystem.readFileString(path.join(adminDir, "gitdir"));
      const registered = path.dirname(path.resolve(adminDir, gitdir.replace(/\r?\n$/, "")));
      yield* runGit("GitVcsDriver.createWorktree.unlock", cwd, [
        "worktree",
        "unlock",
        "--",
        registered,
      ]);
      if (remove) yield* removeWorktree({ cwd, path: registered, force: true });
    }
  });

  const createWorktree = Effect.fn("createWorktree")(function* (
    input: VcsCreateWorktreeInput,
    options: GitVcsDriver.CreateWorktreeOptions | undefined,
    resolveCommonDir: ReturnType<typeof readGitCommonDir>,
  ) {
    yield* refuseOptionLikeRefName("GitVcsDriver.createWorktree", input.cwd, input.refName);
    yield* refuseOptionLikeRefName("GitVcsDriver.createWorktree", input.cwd, input.newRefName);
    // Git reports the prefix from its physical cwd, so aliases and 8.3 names need no comparison.
    const prefix = yield* executeGit(
      "GitVcsDriver.createWorktree.checkRoot",
      input.cwd,
      ["rev-parse", "--show-prefix"],
      { timeoutMs: 5_000 },
    );
    // A tracked subfolder is a monorepo package; an untracked one only sits inside the repository.
    if (
      prefix.stdout.trim() !== "" &&
      (yield* executeGit(
        "GitVcsDriver.createWorktree.checkTracked",
        input.cwd,
        ["rev-parse", "--verify", "--quiet", "HEAD:./"],
        { timeoutMs: 5_000, allowNonZeroExit: true },
      )).exitCode !== 0
    ) {
      const repositoryRoot = yield* readWorktreeRoot(input.cwd);
      return yield* new GitCommandError({
        operation: "GitVcsDriver.createWorktree",
        command: "git worktree add",
        cwd: input.cwd,
        detail: `Cannot create a worktree from "${input.cwd}" because it is not tracked by the Git repository at "${repositoryRoot ?? "an ancestor folder"}" that contains it. Add the repository root as a project to create a worktree of that repository, or run git init in the project folder to give it its own repository.`,
      });
    }
    const targetBranch = input.newRefName ?? input.refName;
    const resolveWorktreePath = Effect.gen(function* () {
      if (input.path != null) return input.path;
      // Resolve sub/.. before taking the basename.
      const repoName = path.basename(path.resolve(input.cwd));
      const parentDir = resolveWorktreesDirectory(
        options?.worktreesDirectory ?? "",
        worktreesDir,
        path,
        yield* HostProcess.HomeDirectory,
      );
      if (parentDir === null) {
        return yield* new GitCommandError({
          operation: "GitVcsDriver.createWorktree",
          command: "git worktree add",
          cwd: input.cwd,
          detail: `The worktree location "${options?.worktreesDirectory}" must be an absolute folder on this machine, not a drive root. Change it in Settings → Worktrees.`,
        });
      }
      const identity = `${yield* resolveCommonDir}\0${targetBranch}`;
      const hash = yield* digest.digest(Digest.sha256, new TextEncoder().encode(identity));
      // UTF-8 bytes bound UTF-16 length too, leaving room for files on Windows.
      let prefix = "";
      for (const character of targetBranch.replace(/\//g, "-")) {
        if (Buffer.byteLength(prefix + character) > 23) break;
        prefix += character;
      }
      const basePath = path.join(parentDir, repoName, `${prefix}-${Hex.encode(hash).slice(0, 16)}`);
      // The name is stable per branch, so a folder left by an earlier worktree must not block it.
      let candidate = basePath;
      for (
        let suffix = 2;
        yield* fileSystem.exists(candidate).pipe(Effect.orElseSucceed(() => false));
        suffix++
      ) {
        candidate = `${basePath}-${suffix}`;
      }
      return candidate;
    });
    const newRefName = input.newRefName;
    // Read sparse patterns before the branch exists so a missing pattern file leaves nothing behind.
    // Older Git still creates worktrees normally, but cannot prove ownership for cancellation.
    const { rawWorktreePath, sparsePatterns, addHelp } = yield* Effect.all(
      {
        rawWorktreePath: resolveWorktreePath,
        sparsePatterns: readWorktreeSparsePatterns(input.cwd, input.refName),
        addHelp: newRefName
          ? executeGit(
              "GitVcsDriver.createWorktree.capabilities",
              input.cwd,
              ["worktree", "add", "-h"],
              { allowNonZeroExit: true },
            )
          : Effect.succeed(null),
      },
      { concurrency: "unbounded" },
    );
    // Later steps run git inside the worktree, so resolve a relative path the way worktree add does.
    const worktreePath = path.resolve(input.cwd, rawWorktreePath);
    const lockReason =
      addHelp && `${addHelp.stdout}\n${addHelp.stderr}`.includes("--reason")
        ? `t3-create-${yield* random.uuidV4()}`
        : undefined;

    if (newRefName) {
      // Kept apart from the checkout so the shared-config lock only covers the tracking write.
      yield* createBranchAt(
        "GitVcsDriver.createWorktree.createBranch",
        { cwd: input.cwd, branch: newRefName, startPoint: input.refName },
        "git branch failed",
      );
    }
    const checkoutRef = newRefName ?? input.refName;
    const progress = options?.progress;
    const onCheckoutProgress = progress?.onCheckoutProgress;
    const checkoutProgressOptions: ExecuteGitOptions = onCheckoutProgress
      ? {
          // Git only prints checkout progress when stderr is a tty or the
          // delay elapsed. GIT_PROGRESS_DELAY=0 forces it through the pipe.
          env: { GIT_PROGRESS_DELAY: "0" },
          progress: {
            onStderrLine: (line) => {
              const parsed = parseGitCheckoutProgressLine(line);
              return parsed ? onCheckoutProgress(parsed) : Effect.void;
            },
          },
        }
      : {};

    // Both reads leave the repository alone, so they share one round trip before the checkout.
    const [configuredCheckoutWorkers, base] = yield* Effect.all(
      [
        readConfigValue(input.cwd, "checkout.workers"),
        input.newRefName && input.baseRefName
          ? resolveBranchBase(input.cwd, input.baseRefName)
          : Effect.succeed(null),
      ],
      { concurrency: "unbounded" },
    );
    const checkoutWorkers = configuredCheckoutWorkers ?? "0";
    // The cache clones a full checkout, so a sparse worktree uses Git's own checkout.
    const fastCheckout =
      checkoutCache !== undefined && options?.fastCheckout === true && sparsePatterns === null;
    const cacheGeneration = fastCheckout ? yield* checkoutCache.currentGeneration : 0;
    const stockCheckout = executeGitWithStableDiagnostics(
      "GitVcsDriver.createWorktree",
      input.cwd,
      [
        "-c",
        `checkout.workers=${checkoutWorkers}`,
        "worktree",
        "add",
        ...(sparsePatterns === null ? [] : ["--no-checkout"]),
        ...(lockReason ? ["--lock", "--reason", lockReason] : []),
        "--",
        worktreePath,
        checkoutRef,
      ],
      {
        fallbackErrorDetail: "git worktree add failed",
        // Large checkouts and post-checkout hooks can legitimately run for many
        // minutes; a fixed deadline kills them and leaves an orphaned worktree.
        timeoutMs: null,
        // Hooks and filter drivers may print without bound; only progress lines are read.
        appendTruncationMarker: true,
        keepLineCallbacksAfterTruncation: true,
        ...(sparsePatterns === null ? checkoutProgressOptions : {}),
      },
    );
    const sparseCheckout =
      sparsePatterns === null
        ? Effect.void
        : Effect.gen(function* () {
            // The first sparse-checkout in a repository enables extensions.worktreeConfig.
            yield* runGit(
              "GitVcsDriver.createWorktree.sparseCheckout",
              worktreePath,
              ["sparse-checkout", "set", "--no-cone", "--stdin"],
              { stdin: sparsePatterns, writesSharedConfig: true },
            );
            yield* executeGitWithStableDiagnostics(
              "GitVcsDriver.createWorktree.checkout",
              worktreePath,
              ["-c", `checkout.workers=${checkoutWorkers}`, "checkout"],
              {
                fallbackErrorDetail: "git checkout failed",
                timeoutMs: null,
                appendTruncationMarker: true,
                keepLineCallbacksAfterTruncation: true,
                ...checkoutProgressOptions,
              },
            );
          }).pipe(
            // A worktree without its files is no use. removeWorktree refuses a locked worktree,
            // so one that carries the lock reason is unlocked first.
            Effect.onError(() =>
              (lockReason
                ? releaseWorktreeRegistration(input.cwd, resolveCommonDir, lockReason, true)
                : removeWorktree({ cwd: input.cwd, path: worktreePath, force: true })
              ).pipe(Effect.ignore),
            ),
          );
    // Set inside the claim's uninterruptible region: a pending cancel still surfaces as it ends.
    let claimed = false;
    const onWorktreeClaimed = progress?.onWorktreeClaimed;
    yield* (
      fastCheckout
        ? checkoutCache
            .create({
              cwd: input.cwd,
              worktreePath,
              refName: checkoutRef,
              checkoutWorkers,
              lockReason,
            })
            .pipe(Effect.flatMap((cloned) => (cloned ? Effect.void : stockCheckout)))
        : stockCheckout
    ).pipe(
      Effect.andThen(sparseCheckout),
      Effect.andThen(
        fastCheckout ? checkoutCache.schedule(worktreePath, cacheGeneration) : Effect.void,
      ),
      Effect.andThen(
        onWorktreeClaimed
          ? Effect.uninterruptible(
              onWorktreeClaimed(worktreePath).pipe(
                Effect.andThen(
                  Effect.sync(() => {
                    claimed = true;
                  }),
                ),
              ),
            )
          : Effect.void,
      ),
      Effect.onError((cause) =>
        newRefName && !claimed
          ? // A failed hook keeps its worktree, as Git does; only a cancel abandons it.
            (Cause.hasInterrupts(cause)
              ? lockReason
                ? releaseWorktreeRegistration(input.cwd, resolveCommonDir, lockReason, true)
                : Effect.void
              : Effect.void
            ).pipe(
              Effect.andThen(
                deleteLocalBranch({ cwd: input.cwd, refName: newRefName, force: true }),
              ),
              Effect.catch((cause) =>
                Effect.logWarning("could not clean up a failed worktree or its branch", { cause }),
              ),
            )
          : Effect.void,
      ),
      Effect.onExit(() =>
        lockReason
          ? releaseWorktreeRegistration(input.cwd, resolveCommonDir, lockReason, false).pipe(
              Effect.catch((cause) =>
                Effect.logWarning("could not unlock a created worktree", { cause }),
              ),
            )
          : Effect.void,
      ),
    );

    // Before the worktree is returned: a refresh holds index.lock, so running it in the
    // background would race the setup script's and the agent's own git commands.
    yield* refreshNewWorktreeIndex(
      worktreePath,
      options?.refreshIndexBeforeReturning === true,
    ).pipe(
      Effect.catch((cause) =>
        Effect.logWarning(
          "worktree index refresh failed; Git keeps re-reading its files until the index is rewritten",
          { worktreePath, cause },
        ),
      ),
    );

    if (newRefName && base) {
      yield* Effect.gen(function* () {
        yield* writeConfigValue({
          cwd: input.cwd,
          key: branchBaseConfigKey(newRefName),
          value: base.branchName,
        });
        if (base.baseRef.startsWith("refs/remotes/")) {
          // The base key names a branch on the host; this one keeps the remote it came from.
          yield* writeConfigValue({
            cwd: input.cwd,
            key: `branch.${newRefName}.z3code-merge-base-ref`,
            value: base.baseRef,
          });
        }
      }).pipe(
        Effect.catchTags({
          GitCommandError: () =>
            Effect.logWarning("worktree base-ref configuration failed; using base-branch fallback"),
        }),
      );
    }

    return {
      worktree: {
        path: worktreePath,
        refName: targetBranch,
      },
    };
  });

  const resolveCommit: GitVcsDriver.GitVcsDriver["Service"]["resolveCommit"] = Effect.fn(
    "resolveCommit",
  )(function* (input) {
    const commitSha = yield* runGitStdout("GitVcsDriver.resolveCommit", input.cwd, [
      "rev-parse",
      "--verify",
      `${input.revision}^{commit}`,
    ]).pipe(Effect.map((stdout) => stdout.trim()));

    return { commitSha };
  });

  const resolveRemoteTrackingCommit: GitVcsDriver.GitVcsDriver["Service"]["resolveRemoteTrackingCommit"] =
    Effect.fn("resolveRemoteTrackingCommit")(function* (input) {
      const remoteNames = yield* listRemoteNames(input.cwd);
      const parsedRemoteRef = parseRemoteRefWithRemoteNames(
        input.refName,
        remoteNames.toSorted((left, right) => right.length - left.length),
      );
      const remoteRefName =
        parsedRemoteRef?.remoteRef ?? `${input.fallbackRemoteName}/${input.refName}`;
      const commitSha = yield* runGitStdout("GitVcsDriver.resolveRemoteTrackingCommit", input.cwd, [
        "rev-parse",
        "--verify",
        `refs/remotes/${remoteRefName}^{commit}`,
      ]).pipe(Effect.map((stdout) => stdout.trim()));

      return { commitSha, remoteRefName };
    });

  /**
   * Unlinks links under `target` without following them and removes the
   * directories that leaves empty. Returns false when anything else remains.
   */
  // Recursive filesystem traversal can visit many entries; removeWorktree owns the operation span.
  const removeLeftoverLinks = Effect.fnUntraced(function* (
    target: string,
  ): Effect.fn.Return<boolean, PlatformError.PlatformError | RemoveEmptyDirectoryError> {
    if (Option.isSome(yield* fileSystem.readLink(target).pipe(Effect.option))) {
      yield* fileSystem.remove(target);
      return true;
    }
    if ((yield* fileSystem.stat(target)).type !== "Directory") return false;
    let empty = true;
    for (const name of yield* fileSystem.readDirectory(target)) {
      if (!(yield* removeLeftoverLinks(path.join(target, name)))) empty = false;
    }
    // Only an empty directory goes, so files written since the listing stay.
    return empty && (yield* removeEmptyDirectory(target));
  });

  const removeWorktree: GitVcsDriver.GitVcsDriver["Service"]["removeWorktree"] = Effect.fn(
    "removeWorktree",
  )(function* (input) {
    // Git also matches a worktree by its short name, which can name a different
    // folder than this path. Resolving it once keeps Git, the folder deletion
    // in removeLinkedWorktree, and the leftover cleanup below on one directory.
    const target = path.resolve(input.cwd, input.path);
    yield* FiberMap.remove(indexRefreshes, target);
    const result = yield* removeLinkedWorktree({
      operation: "GitVcsDriver.removeWorktree",
      cwd: input.cwd,
      worktreePath: target,
      force: input.force === true,
      execute,
      run: (args, cwd) =>
        executeGitWithStableDiagnostics("GitVcsDriver.removeWorktree", cwd, args, {
          timeoutMs: WORKTREE_REMOVE_TIMEOUT_MS,
          allowNonZeroExit: true,
        }).pipe(Effect.map((result) => ({ ...result, args }))),
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );
    if (result.exitCode === 0) {
      // Git for Windows reports success without removing NTFS junctions or their parent directories.
      // Log leftover cleanup failures: Git already unregistered the worktree, so removal cannot be retried.
      if (yield* fileSystem.exists(target).pipe(Effect.orElseSucceed(() => false))) {
        const removed = yield* removeLeftoverLinks(target).pipe(
          Effect.catch((error) =>
            Effect.logWarning("GitVcsDriver.removeWorktree: failed to delete leftover links", {
              path: target,
              error,
            }).pipe(Effect.as(true)),
          ),
        );
        if (!removed) {
          yield* Effect.logWarning(
            "GitVcsDriver.removeWorktree: kept files written after git removed the worktree",
            { path: target },
          );
        }
      }
      return;
    }
    // Threads share paths and outside Git can remove worktrees; already-gone removals are no-ops.
    const alreadyGone =
      isMissingWorktreeStderr(result.stderr) &&
      !(yield* fileSystem.exists(target).pipe(Effect.orElseSucceed(() => false)));
    if (alreadyGone) {
      yield* pruneWorktrees({ cwd: input.cwd });
      return;
    }
    yield* Effect.logWarning(
      `GitVcsDriver.removeWorktree: git worktree remove exited with code ${result.exitCode} for ${input.path} (stderr length ${result.stderr.length}).`,
    );
    return yield* new GitCommandError({
      ...gitCommandContext({
        operation: "GitVcsDriver.removeWorktree",
        cwd: input.cwd,
        args: result.args,
      }),
      detail: "git worktree remove failed",
      ...(result.exitCode === null ? {} : { exitCode: result.exitCode }),
      stdoutLength: result.stdout.length,
      stderrLength: result.stderr.length,
    });
  });

  const pruneWorktrees: GitVcsDriver.GitVcsDriver["Service"]["pruneWorktrees"] = Effect.fn(
    "pruneWorktrees",
  )(function* (input) {
    yield* executeGit("GitVcsDriver.pruneWorktrees", input.cwd, ["worktree", "prune"], {
      timeoutMs: 15_000,
      fallbackErrorDetail: "git worktree prune failed",
    });
  });

  const deleteLocalBranch: GitVcsDriver.GitVcsDriver["Service"]["deleteLocalBranch"] = Effect.fn(
    "deleteLocalBranch",
  )(function* (input) {
    yield* executeGit(
      "GitVcsDriver.deleteLocalBranch",
      input.cwd,
      ["branch", input.force === true ? "-D" : "-d", "--", input.refName],
      {
        timeoutMs: 10_000,
        fallbackErrorDetail: "git branch delete failed",
        // Under contention Git deletes the ref but keeps its config section.
        writesSharedConfig: true,
      },
    );
  });

  const switchRef: GitVcsDriver.GitVcsDriver["Service"]["switchRef"] = Effect.fn("switchRef")(
    function* (input) {
      const [localInputExists, remoteExists] = yield* Effect.all(
        [
          executeGit(
            "GitVcsDriver.switchRef.localInputExists",
            input.cwd,
            ["show-ref", "--verify", "--quiet", `refs/heads/${input.refName}`],
            {
              timeoutMs: 5_000,
              allowNonZeroExit: true,
            },
          ).pipe(Effect.map((result) => result.exitCode === 0)),
          executeGit(
            "GitVcsDriver.switchRef.remoteExists",
            input.cwd,
            ["show-ref", "--verify", "--quiet", `refs/remotes/${input.refName}`],
            {
              timeoutMs: 5_000,
              allowNonZeroExit: true,
            },
          ).pipe(Effect.map((result) => result.exitCode === 0)),
        ],
        { concurrency: "unbounded" },
      );

      const localTrackingBranch =
        remoteExists && !localInputExists
          ? yield* executeGit(
              "GitVcsDriver.switchRef.localTrackingBranch",
              input.cwd,
              // `:short` prefixes a name a tag shares with `heads/`, so names are unambiguous here.
              ["for-each-ref", "--format=%(refname:lstrip=2)\t%(upstream)", "refs/heads"],
              {
                timeoutMs: 5_000,
                allowNonZeroExit: true,
              },
            ).pipe(
              Effect.map((result) =>
                result.exitCode === 0
                  ? parseTrackingBranchByUpstreamRef(result.stdout, `refs/remotes/${input.refName}`)
                  : null,
              ),
            )
          : null;

      const localTrackedBranchCandidate =
        remoteExists && !localInputExists && !localTrackingBranch
          ? yield* executeGit("GitVcsDriver.switchRef.remoteNames", input.cwd, ["remote"], {
              timeoutMs: 5_000,
              allowNonZeroExit: true,
            }).pipe(
              Effect.map((result) => {
                const remoteNames = result.exitCode === 0 ? parseRemoteNames(result.stdout) : [];
                return (
                  parseRemoteRefWithRemoteNames(input.refName, remoteNames)?.branchName ??
                  deriveLocalBranchNameFromRemoteRef(input.refName)
                );
              }),
            )
          : null;
      const localTrackedBranchTargetExists =
        localTrackedBranchCandidate !== null
          ? yield* executeGit(
              "GitVcsDriver.switchRef.localTrackedBranchTargetExists",
              input.cwd,
              ["show-ref", "--verify", "--quiet", `refs/heads/${localTrackedBranchCandidate}`],
              {
                timeoutMs: 5_000,
                allowNonZeroExit: true,
              },
            ).pipe(Effect.map((result) => result.exitCode === 0))
          : false;

      const newTrackingBranch =
        localTrackedBranchCandidate !== null && !localTrackedBranchTargetExists
          ? localTrackedBranchCandidate
          : null;

      const checkoutArgs = localInputExists
        ? ["checkout", input.refName]
        : newTrackingBranch
          ? ["checkout", newTrackingBranch]
          : remoteExists && !localTrackingBranch
            ? localTrackedBranchCandidate
              ? [
                  "checkout",
                  "--track",
                  "-b",
                  localTrackedBranchCandidate,
                  `refs/remotes/${input.refName}`,
                ]
              : ["checkout", "--track", input.refName]
            : remoteExists && localTrackingBranch
              ? ["checkout", localTrackingBranch]
              : ["checkout", input.refName];

      yield* refuseOptionLikeRefName("GitVcsDriver.switchRef", input.cwd, checkoutArgs.at(-1));

      // Created before the checkout so the shared-config lock is not held while files are written.
      // Not rolled back on failure: Git may already have switched HEAD to it (post-checkout hooks).
      if (newTrackingBranch) {
        const startRef = `refs/remotes/${input.refName}`;
        yield* executeGitWithStableDiagnostics(
          "GitVcsDriver.switchRef.createTrackingBranch",
          input.cwd,
          ["branch", "--no-track", "--", newTrackingBranch, startRef],
          { fallbackErrorDetail: "git branch create failed" },
        );
        // An untracked branch of this name would make every later switch to the remote detach.
        yield* executeGitWithStableDiagnostics(
          "GitVcsDriver.switchRef.trackRemote",
          input.cwd,
          ["branch", `--set-upstream-to=${startRef}`, "--", newTrackingBranch],
          { writesSharedConfig: true },
        ).pipe(
          retryWhileConfigLocked,
          Effect.tapError(() =>
            executeGit(
              "GitVcsDriver.switchRef.removeUntrackedBranch",
              input.cwd,
              ["update-ref", "-d", `refs/heads/${newTrackingBranch}`, startRef],
              { allowNonZeroExit: true },
            ),
          ),
        );
      }

      // A stale ref must not turn into a path checkout that discards local edits.
      const checkoutResult = yield* executeGitWithStableDiagnostics(
        "GitVcsDriver.switchRef.checkout",
        input.cwd,
        [...checkoutArgs, "--"],
        {
          // Killing a checkout midway (large or LFS repos) leaves a half-updated working tree.
          timeoutMs: null,
          allowNonZeroExit: true,
          // Creating a branch writes its upstream; Git also guesses a remote branch for a missing name.
          writesSharedConfig: checkoutArgs[1] === "--track" || (!localInputExists && !remoteExists),
        },
      );
      if (checkoutResult.exitCode !== 0) {
        const reason = classifyGitFailure(checkoutResult.stderr);
        return yield* new GitCommandError({
          ...gitCommandContext({
            operation: "GitVcsDriver.switchRef.checkout",
            cwd: input.cwd,
            args: [...checkoutArgs, "--"],
          }),
          ...(reason === null ? {} : { reason }),
          detail: checkoutFailureDetail(checkoutResult.stderr),
          ...(checkoutResult.exitCode === null ? {} : { exitCode: checkoutResult.exitCode }),
          stdoutLength: checkoutResult.stdout.length,
          stderrLength: checkoutResult.stderr.length,
        });
      }

      const refName = yield* runGitStdout("GitVcsDriver.switchRef.currentBranch", input.cwd, [
        "branch",
        "--show-current",
      ]).pipe(Effect.map((stdout) => trimAsciiWhitespace(stdout) || null));

      return { refName };
    },
  );

  const createRef: GitVcsDriver.GitVcsDriver["Service"]["createRef"] = Effect.fn("createRef")(
    function* (input) {
      yield* executeGit(
        "GitVcsDriver.createRef",
        input.cwd,
        ["branch", "--", input.refName, ...(input.startPoint ? [input.startPoint] : [])],
        {
          timeoutMs: 10_000,
          fallbackErrorDetail: "git branch create failed",
          // `branch.autoSetupMerge=always` records the starting branch as the upstream.
          writesSharedConfig: true,
        },
      );
      if (input.switchRef) {
        yield* switchRef({ cwd: input.cwd, refName: input.refName });
      }

      return { refName: input.refName };
    },
  );

  const initRepo: GitVcsDriver.GitVcsDriver["Service"]["initRepo"] = (input) =>
    executeGit("GitVcsDriver.initRepo", input.cwd, ["init"], {
      timeoutMs: 10_000,
      fallbackErrorDetail: "git init failed",
    }).pipe(Effect.asVoid);

  const listLocalBranchNames: GitVcsDriver.GitVcsDriver["Service"]["listLocalBranchNames"] = (
    cwd,
  ) =>
    runGitStdout("GitVcsDriver.listLocalBranchNames", cwd, [
      "branch",
      "--list",
      "--no-column",
      "--format=%(refname:lstrip=2)",
    ]).pipe(
      Effect.map((stdout) => {
        const branchNames: Array<string> = [];
        for (const line of stdout.split("\n")) {
          const branchName = trimAsciiWhitespace(line);
          if (branchName.length > 0) {
            branchNames.push(branchName);
          }
        }
        return branchNames;
      }),
    );

  const listWorktreePaths: GitVcsDriver.GitVcsDriver["Service"]["listWorktreePaths"] = Effect.fn(
    "GitVcsDriver.listWorktreePaths",
  )(function* (cwd) {
    const { stdout, stdoutTruncated } = yield* executeWorktreeList(
      "GitVcsDriver.listWorktreePaths",
      cwd,
      [],
    );
    if (stdoutTruncated) return [];
    const candidates = stdout.split("\0\0").flatMap((record, index) => {
      const [header, ...fields] = record.split("\0");
      if (
        !header?.startsWith("worktree ") ||
        fields.some(
          (field) => field === "bare" || field === "prunable" || field.startsWith("prunable "),
        )
      ) {
        return [];
      }
      const worktree = header.slice("worktree ".length);
      return path.isAbsolute(worktree)
        ? [{ worktree: path.normalize(worktree), main: index === 0 }]
        : [];
    });
    if (candidates.length === 0) return [];
    const commonDir = yield* readGitCommonDir(cwd);
    if (commonDir === null) return [];

    const valid = yield* Effect.filter(
      candidates,
      ({ worktree, main }) =>
        Effect.gen(function* () {
          // Locked registrations can outlive their checkouts, and Git can list a separate metadata
          // directory as the main worktree. Probe the current directory before granting access.
          const physical = yield* fileSystem.realPath(worktree);
          const result = yield* executeGit(
            "GitVcsDriver.validateWorktreePath",
            physical,
            ["rev-parse", "--is-inside-git-dir", "--is-inside-work-tree", "--show-toplevel"],
            { allowNonZeroExit: true, timeoutMs: 5_000 },
          );
          const prefix = "false\ntrue\n";
          if (
            result.exitCode !== 0 ||
            result.stdoutTruncated ||
            !result.stdout.startsWith(prefix)
          ) {
            return false;
          }
          const root = result.stdout.slice(prefix.length).replace(/\n$/, "");
          if (!path.isAbsolute(root)) return false;
          const physicalRoot = yield* fileSystem.realPath(root);
          if (path.relative(physicalRoot, physical) !== "") return false;
          const candidateCommonDir = yield* readGitCommonDir(physical);
          if (candidateCommonDir === null || path.relative(commonDir, candidateCommonDir) !== "") {
            return false;
          }

          const gitDir = yield* executeGit(
            "GitVcsDriver.validateWorktreePath.gitDir",
            physical,
            ["rev-parse", "--absolute-git-dir"],
            { timeoutMs: 5_000 },
          );
          const gitDirPath = gitDir.stdout.replace(/\n$/, "");
          if (gitDir.stdoutTruncated || !path.isAbsolute(gitDirPath)) return false;
          const adminDir = yield* fileSystem.realPath(gitDirPath);
          if (main) return path.relative(commonDir, adminDir) === "";
          // Git lists the main entry first. A linked entry must point back from its own admin dir.
          if (path.relative(path.join(commonDir, "worktrees"), path.dirname(adminDir)) !== "") {
            return false;
          }
          const gitFile = yield* fileSystem.readFileString(path.join(adminDir, "gitdir"));
          const registered = path.resolve(adminDir, gitFile.replace(/\r?\n$/, ""));
          if (path.basename(registered) !== ".git") return false;
          const registeredRoot = yield* fileSystem.realPath(path.dirname(registered));
          return path.relative(registeredRoot, physical) === "";
        }).pipe(Effect.orElseSucceed(() => false)),
      { concurrency: 8 },
    );
    return valid.map(({ worktree }) => worktree);
  });

  const withListRefsInvalidation = <A, E>(
    cwd: string,
    effect: Effect.Effect<A, E>,
  ): Effect.Effect<A, E> =>
    effect.pipe(
      Effect.ensuring(
        Effect.all([
          invalidateListRefsSnapshot(cwd).pipe(Effect.ignore),
          invalidateStatusStaticCaches(cwd).pipe(Effect.ignore),
        ]),
      ),
    );
  const invalidateWorktreeCreationCaches = Effect.fn(
    "GitVcsDriverCore.invalidateWorktreeCreationCaches",
  )(function* (cwd: string, resolveCommonDir: ReturnType<typeof readGitCommonDir>) {
    let gitCommonDir = yield* resolveCommonDir.pipe(
      Effect.catchTags({ GitCommandError: () => Effect.succeed(null) }),
    );
    if (gitCommonDir === null) {
      gitCommonDir = yield* Cache.getOption(
        repositoryPathsCache,
        normalizeRepositoryPathsCacheKey(cwd),
      ).pipe(
        Effect.map((cached) => Option.getOrNull(cached)?.gitCommonDir ?? null),
        Effect.orElseSucceed(() => null),
      );
    }
    yield* Effect.all([
      invalidateListRefsSnapshot(cwd, gitCommonDir).pipe(Effect.ignore),
      invalidateStatusStaticCaches(cwd, gitCommonDir).pipe(Effect.ignore),
    ]);
  });
  const initRepoWithListRefsInvalidation: GitVcsDriver.GitVcsDriver["Service"]["initRepo"] = (
    input,
  ) =>
    initRepo(input).pipe(
      Effect.ensuring(
        Effect.gen(function* () {
          const cacheKey = normalizeRepositoryPathsCacheKey(input.cwd);
          yield* Cache.invalidate(repositoryPathsRefreshCache, cacheKey);
          yield* Cache.invalidate(repositoryPathsCache, cacheKey);
          yield* invalidateListRefsSnapshot(input.cwd).pipe(Effect.ignore);
        }),
      ),
    );

  // Forwarders retain the underlying Git operation spans.
  return GitVcsDriver.GitVcsDriver.of({
    execute,
    status,
    statusDetails,
    statusDetailsLocal,
    statusDetailsRemote,
    readStatusPoll,
    readStatusRefreshRefs: readBranchPickerRefs,
    readRefSnapshot,
    readConfigValue,
    resolveBranchName,
    listRefs,
    createWorktree: Effect.fnUntraced(function* (input, options) {
      // Share a successful common-dir lookup across naming, unlock, and invalidation; retry null/errors.
      let cachedCommonDir: string | null = null;
      const resolveCommonDir = Effect.gen(function* () {
        return (cachedCommonDir ??= yield* readGitCommonDir(input.cwd));
      });
      return yield* createWorktree(input, options, resolveCommonDir).pipe(
        Effect.ensuring(invalidateWorktreeCreationCaches(input.cwd, resolveCommonDir)),
      );
    }),
    clearWorktreeCheckoutCache: checkoutCache?.clear ?? Effect.void,
    resolveCommit,
    resolvePrimaryRemoteName,
    resolvePublishedBranchRef,
    resolveDefaultBranchName,
    remoteExists,
    remoteBranchExists,
    resolveRemoteTrackingCommit,
    createBranch: Effect.fnUntraced(function* (input) {
      return yield* withListRefsInvalidation(input.cwd, createBranch(input));
    }),
    removeWorktree: Effect.fnUntraced(function* (input) {
      return yield* withListRefsInvalidation(input.cwd, removeWorktree(input));
    }),
    pruneWorktrees: Effect.fnUntraced(function* (input) {
      return yield* withListRefsInvalidation(input.cwd, pruneWorktrees(input));
    }),
    deleteLocalBranch: Effect.fnUntraced(function* (input) {
      return yield* withListRefsInvalidation(input.cwd, deleteLocalBranch(input));
    }),
    createRef: Effect.fnUntraced(function* (input) {
      return yield* withListRefsInvalidation(input.cwd, createRef(input));
    }),
    switchRef: Effect.fnUntraced(function* (input) {
      return yield* withListRefsInvalidation(input.cwd, switchRef(input));
    }),
    initRepo: initRepoWithListRefsInvalidation,
    invalidateRefs: Effect.fn("GitVcsDriver.invalidateRefs")(function* (cwd) {
      // First, so a cached "not a repository" cannot end the ref invalidation early.
      const cacheKey = normalizeRepositoryPathsCacheKey(cwd);
      yield* Cache.invalidate(repositoryPathsRefreshCache, cacheKey);
      yield* Cache.invalidate(repositoryPathsCache, cacheKey);
      return yield* withListRefsInvalidation(cwd, Effect.void);
    }),
    listLocalBranchNames,
    listWorktreePaths,
  });
});
