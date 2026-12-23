import {
  isCompactionCommandMessage,
  type OrchestrationV2ProjectedTurnItem,
  type ThreadId,
  type VcsStatusLocalResult,
} from "@t3tools/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import type * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import type * as VcsStatusBroadcaster from "../vcs/VcsStatusBroadcaster.ts";

export const SENDER_BRIEF_MAX_BYTES = 1_024;
const READ_TIMEOUT = Duration.seconds(2);
const MAX_FILE_NAMES = 6;
const MAX_FILE_NAMES_BYTES = 320;
const MAX_COMMAND_CHARS = 120;
const REQUEST_PAGE_SIZE = 100;
const RECENT_ACTIVITY_ITEMS = 50;

interface SenderBriefFacts {
  readonly threadId: ThreadId;
  readonly ownWorktree: boolean;
  readonly requestPosition: number | undefined;
  readonly checkout:
    | {
        readonly cwd: string;
        readonly commitSha: string | undefined;
        readonly status: Pick<VcsStatusLocalResult, "refName" | "workingTree">;
      }
    | undefined;
  readonly command:
    | { readonly input: string; readonly exitCode?: number | undefined; readonly status: string }
    | undefined;
}

const utf8Bytes = (text: string) => Buffer.byteLength(text, "utf8");
const oneLine = (text: string) => text.replace(/[\s\p{Cc}]+/gu, " ").trim();

function requestLine({ threadId, requestPosition }: SenderBriefFacts) {
  if (requestPosition === undefined) return undefined;
  const read = JSON.stringify({ threadId, afterPosition: requestPosition - 1 });
  return `User's latest request there: thread_read ${read}`;
}

function checkoutLine({ checkout, ownWorktree }: SenderBriefFacts) {
  if (checkout === undefined) return undefined;
  const { cwd, commitSha, status } = checkout;
  const place = [
    oneLine(cwd),
    ...(status.refName === null ? [] : [`branch ${status.refName}`]),
    ...(commitSha === undefined ? [] : [`commit ${commitSha.slice(0, 10)}`]),
  ].join(", ");
  return ownWorktree
    ? `Sender's folder: ${place}. You have a separate worktree that starts from the commit.`
    : `Folder you share with the sender: ${place}`;
}

function uncommittedLine({ checkout, ownWorktree }: SenderBriefFacts) {
  if (checkout === undefined) return undefined;
  const { files, insertions, deletions } = checkout.status.workingTree;
  if (files.length === 0) return "Uncommitted changes: none";
  const names: Array<string> = [];
  let bytes = 0;
  for (const file of files.slice(0, MAX_FILE_NAMES)) {
    const name = oneLine(file.path);
    bytes += utf8Bytes(name) + 2;
    if (bytes > MAX_FILE_NAMES_BYTES) break;
    names.push(name);
  }
  const rest = files.length - names.length;
  const listed = [...names, ...(rest > 0 && names.length > 0 ? [`${rest} more`] : [])].join(", ");
  const count = `${files.length} ${files.length === 1 ? "file" : "files"} (+${insertions} -${deletions})`;
  return `Uncommitted changes${ownWorktree ? " missing from your worktree" : ""}: ${count}${listed === "" ? "" : `: ${listed}`}`;
}

function commandLine({ command }: SenderBriefFacts) {
  if (command === undefined) return undefined;
  const chars = [...oneLine(command.input)];
  const text = chars.slice(0, MAX_COMMAND_CHARS).join("");
  const outcome =
    command.exitCode === undefined ? `${command.status}, no exit code` : `exit ${command.exitCode}`;
  return `Sender's last finished command (${outcome}): ${text}${chars.length > MAX_COMMAND_CHARS ? "…" : ""}`;
}

/** One fact per line, most useful first. A line that does not fit the byte limit is left out whole. */
function formatSenderBrief(facts: SenderBriefFacts): string | undefined {
  let brief = "";
  for (const line of [
    requestLine(facts),
    checkoutLine(facts),
    uncommittedLine(facts),
    commandLine(facts),
  ]) {
    if (line === undefined) continue;
    const next = brief === "" ? line : `${brief}\n${line}`;
    if (utf8Bytes(next) <= SENDER_BRIEF_MAX_BYTES) brief = next;
  }
  return brief === "" ? undefined : brief;
}

const isUserRequest = ({ item }: OrchestrationV2ProjectedTurnItem) =>
  item.type === "user_message" &&
  item.createdBy === "user" &&
  !isCompactionCommandMessage({ ...item, role: "user" });

/** Reads what a delegated child should know about its sender. A fact it cannot read is left out. */
export const captureSenderBrief = Effect.fn("captureSenderBrief")(function* (
  services: {
    readonly threads: Pick<
      ThreadManagementService.ThreadManagementService["Service"],
      "getTimelinePage"
    >;
    readonly vcsStatus: Pick<
      VcsStatusBroadcaster.VcsStatusBroadcaster["Service"],
      "refreshLocalStatus"
    >;
    readonly git: Pick<GitVcsDriver.GitVcsDriver["Service"], "resolveCommit">;
  },
  input: {
    readonly threadId: ThreadId;
    readonly cwd: string | undefined;
    readonly ownWorktree: boolean;
  },
) {
  const { threadId, cwd, ownWorktree } = input;

  const readRequestPosition = Effect.gen(function* () {
    let beforePosition = Number.POSITIVE_INFINITY;
    while (true) {
      const page = yield* services.threads.getTimelinePage(threadId, {
        view: "messages",
        beforePosition,
        limit: REQUEST_PAGE_SIZE,
      });
      const request = page.items.findLast(isUserRequest);
      if (request !== undefined) return request.position;
      const first = page.items[0];
      if (!page.hasEarlier || first === undefined) return undefined;
      beforePosition = first.position;
    }
  });

  const readCheckout = Effect.gen(function* () {
    if (cwd === undefined) return undefined;
    const status = yield* services.vcsStatus.refreshLocalStatus(cwd);
    if (!status.isRepo) return undefined;
    // A repository without commits still has a branch and files worth naming.
    const commitSha = yield* services.git.resolveCommit({ cwd, revision: "HEAD" }).pipe(
      Effect.map((commit) => commit.commitSha),
      Effect.orElseSucceed(() => undefined),
    );
    return { cwd, status, commitSha };
  });

  const readCommand = Effect.gen(function* () {
    const page = yield* services.threads.getTimelinePage(threadId, {
      view: "activity",
      beforePosition: Number.POSITIVE_INFINITY,
      limit: RECENT_ACTIVITY_ITEMS,
    });
    return page.items
      .map(({ item }) => item)
      .findLast(
        (item) =>
          item.type === "command_execution" &&
          item.monitor !== true &&
          (item.status === "completed" || item.status === "failed"),
      );
  });

  const orOmit = <A, E>(fact: string, read: Effect.Effect<A | undefined, E>) =>
    read.pipe(
      Effect.timeoutOption(READ_TIMEOUT),
      Effect.map(Option.getOrUndefined),
      Effect.catchCause((cause) =>
        Effect.logDebug("Left a fact out of the sender brief", { fact, cause }).pipe(
          Effect.as(undefined),
        ),
      ),
    );

  const [requestPosition, checkout, command] = yield* Effect.all(
    [
      orOmit("request", readRequestPosition),
      orOmit("checkout", readCheckout),
      orOmit("command", readCommand),
    ],
    { concurrency: "unbounded" },
  );
  return formatSenderBrief({
    threadId,
    ownWorktree,
    requestPosition,
    checkout,
    command: command?.type === "command_execution" ? command : undefined,
  });
});
