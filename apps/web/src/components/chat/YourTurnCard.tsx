import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProviderApprovalDecision,
  type RuntimeRequestId,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import {
  FULL_ACCESS_OVERRIDE_QUESTION,
  fullAccessOverrideExplanation,
  type ChildThreadApproval,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { msg, T, useGT, useMessages, Var, type Msg } from "gt-react";
import {
  type ComponentProps,
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { PendingApproval } from "../../session-logic";
import { useEnvironmentScope } from "../../state/session";
import { childThreadApprovalsAtom, threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ApprovalText } from "./ApprovalText";
import { approvalOptions, ComposerPendingApprovalActions } from "./ComposerPendingApprovalActions";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { ComposerSurface } from "./ComposerSurface";
import { RequestError, RequestGone, YourTurnActions, YourTurnItem } from "./YourTurnItem";

export interface ApprovalAnswerHandle {
  /** False when the open request does not take this answer now. */
  readonly answer: (decision: "accept" | "decline") => boolean;
}

export interface ApprovalKeyHints {
  readonly accept: string | null;
  readonly decline: string | null;
}

// A key meant for something else can land just as a request opens.
const APPROVAL_KEY_GUARD_MS = 500;

const APPROVAL_COPY = {
  command: {
    title: msg("Run this command?"),
    label: msg("Command approval"),
    detailLabel: msg({ context: "noun, shell command awaiting approval" })`Command`,
  },
  "file-change": {
    title: msg("Change these files?"),
    label: msg("File change approval"),
    detailLabel: msg("File change"),
  },
  "file-read": {
    title: msg("Read this file?"),
    label: msg("File read approval"),
    detailLabel: msg("File to read"),
  },
  permission: {
    title: msg("Allow this?"),
    label: msg("App permission approval"),
    detailLabel: msg("Permission request"),
  },
  "mcp-elicitation": {
    title: msg("Allow access to this app?"),
    label: msg("App access approval"),
    detailLabel: msg("App access request"),
  },
} satisfies Record<
  PendingApproval["requestKind"],
  { title: string; label: string; detailLabel: string | Msg }
>;

/** Paths in the working folder read shorter without it. */
function withoutFolder(text: string, cwd: string | null) {
  if (cwd === null) return text;
  return text
    .split("\n")
    .map((line) => (line.startsWith(`${cwd}/`) ? line.slice(cwd.length + 1) : line))
    .join("\n");
}

interface ApprovalRequestProps {
  readonly approval: PendingApproval;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly answerRef: Ref<ApprovalAnswerHandle>;
  /** Null while the keys would not answer, such as with text in the message box. */
  readonly keyHints: ApprovalKeyHints | null;
}

function ApprovalRequest({
  approval,
  source = null,
  cwd = null,
  open,
  onOpenChange,
  responding,
  error,
  canOperate,
  note,
  answerRef,
  keyHints,
  onRespond,
}: ApprovalRequestProps & {
  /** The child conversation that asks; null for this one. */
  readonly source?: { readonly title: string; readonly onOpen: () => void } | null;
  /** The folder this conversation works in. */
  readonly cwd?: string | null;
  readonly responding: boolean;
  readonly error: string | null;
  readonly canOperate: boolean;
  readonly note?: ReactNode;
  readonly onRespond: (
    requestId: RuntimeRequestId,
    decision: ProviderApprovalDecision,
  ) => Promise<unknown>;
}) {
  const gt = useGT();
  const m = useMessages();
  const copy = APPROVAL_COPY[approval.requestKind];
  const live = approval.responseCapability === "live";
  const canAnswer = live && canOperate && !responding;
  const file = approval.requestKind === "file-change" || approval.requestKind === "file-read";
  const detail = withoutFolder(approval.detail || m(copy.label), file ? cwd : null);
  const openedAt = useRef(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- times the key guard from the frame the request opened in
  useLayoutEffect(() => {
    if (open) openedAt.current = performance.now();
  }, [open]);
  useImperativeHandle(open ? answerRef : undefined, () => ({
    answer: (decision) => {
      if (!canAnswer || performance.now() - openedAt.current < APPROVAL_KEY_GUARD_MS) return false;
      if (!approvalOptions(approval.options, m).some((option) => option.decision === decision))
        return false;
      void onRespond(approval.requestId, decision);
      return true;
    },
  }));
  return (
    <YourTurnItem
      role="group"
      aria-label={source === null ? m(copy.label) : gt`Approval from ${{ title: source.title }}`}
      open={open}
      onOpenChange={onOpenChange}
      title={m(copy.title)}
      summary={detail.replace(/\s+/g, " ")}
      {...(source === null
        ? {}
        : {
            meta: open ? (
              <InlineButton tone="muted" onClick={source.onOpen}>
                {source.title}
              </InlineButton>
            ) : (
              source.title
            ),
          })}
    >
      <div className="flex flex-col items-start gap-2 px-4 pt-2 *:max-w-full">
        <div className="w-full rounded-md bg-muted px-3 py-2">
          <ApprovalText text={detail} label={m(copy.detailLabel)} />
        </div>
        {approval.appName ? (
          <p className="text-foreground text-sm wrap-anywhere">{approval.appName}</p>
        ) : null}
        {approval.reason ? (
          <p className="select-text text-muted-foreground text-sm wrap-anywhere">
            {approval.reason}
          </p>
        ) : null}
        {approval.fullAccessOverride ? (
          <Popover>
            <PopoverTrigger openOnHover render={<InlineButton tone="muted" />}>
              <span className="text-sm">{m(FULL_ACCESS_OVERRIDE_QUESTION)}</span>
            </PopoverTrigger>
            <PopoverPopup
              aria-label={m(FULL_ACCESS_OVERRIDE_QUESTION)}
              tooltipStyle
              side="top"
              className="max-w-[min(22rem,calc(100vw-2rem))] whitespace-normal"
            >
              {fullAccessOverrideExplanation(approval.fullAccessOverride, m)}
            </PopoverPopup>
          </Popover>
        ) : null}
        {live ? null : <RequestGone child={source !== null} />}
        <RequestError error={error} />
      </div>
      {live ? (
        <YourTurnActions note={note}>
          <ComposerPendingApprovalActions
            requestId={approval.requestId}
            disabled={!canAnswer}
            options={approval.options}
            keyHints={keyHints}
            onRespondToApproval={onRespond}
          />
        </YourTurnActions>
      ) : (
        <div className="h-3" />
      )}
    </YourTurnItem>
  );
}

function ChildApprovalRequest({
  entry,
  onOpenThread,
  ...props
}: Omit<ApprovalRequestProps, "approval"> & {
  entry: ChildThreadApproval;
  onOpenThread: (threadId: ThreadId, environmentId: EnvironmentId) => void;
}) {
  const { thread } = entry;
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToApproval, { reportFailure: false });
  const gt = useGT();
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <ApprovalRequest
      {...props}
      approval={entry.approval}
      source={{
        title: entry.title,
        onOpen: () => onOpenThread(thread.threadId, thread.environmentId),
      }}
      responding={responding}
      error={error}
      canOperate={canOperate}
      onRespond={async (requestId, decision) => {
        setResponding(true);
        setError(null);
        const result = await respond({
          environmentId: thread.environmentId,
          input: { threadId: thread.threadId, requestId, decision },
        });
        if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
          const failure = squashAtomCommandFailure(result);
          setError(
            failure instanceof Error ? failure.message : gt`Failed to submit approval decision.`,
          );
        }
        setResponding(false);
        return result;
      }}
    />
  );
}

const childApprovalKey = (entry: ChildThreadApproval) =>
  JSON.stringify([entry.thread.environmentId, entry.thread.threadId, entry.approval.requestId]);

/**
 * Everything the conversation waits on the user for, standing on the composer: its question, its
 * approvals and its child conversations' approvals. One is open at a time, the first by default.
 */
export function YourTurnCard({
  threadRef,
  cwd,
  question,
  approvals,
  respondingRequestIds,
  requestErrors,
  canOperateThread,
  draftDeclines,
  keyHints,
  answerRef,
  onRespondToApproval,
  onOpenThread,
}: {
  threadRef: ScopedThreadRef | null;
  cwd: string | null;
  question?: Omit<
    ComponentProps<typeof ComposerPendingUserInputPanel>,
    "open" | "onOpenChange" | "error"
  > | null;
  approvals: ReadonlyArray<PendingApproval>;
  respondingRequestIds: ReadonlyArray<RuntimeRequestId>;
  requestErrors: Readonly<Record<string, string>>;
  canOperateThread: boolean;
  /** The message box holds a draft, and sending it declines this conversation's approvals. */
  draftDeclines: boolean;
  keyHints: ApprovalKeyHints | null;
  answerRef: Ref<ApprovalAnswerHandle>;
  onRespondToApproval: ComponentProps<typeof ComposerPendingApprovalActions>["onRespondToApproval"];
  onOpenThread: (threadId: ThreadId, environmentId: EnvironmentId) => void;
}) {
  const childApprovals = useAtomValue(childThreadApprovalsAtom(threadRef));
  const questionKey = question ? `${question.prompt.requestId}:${question.questionIndex}` : null;
  const keys = [
    ...(questionKey === null ? [] : [questionKey]),
    ...approvals.map((approval) => approval.requestId as string),
    ...childApprovals.map(childApprovalKey),
  ];
  const [choice, setChoice] = useState<{ key: string; open: boolean } | null>(null);
  const openKey =
    choice === null || !keys.includes(choice.key)
      ? (keys[0] ?? null)
      : choice.open
        ? choice.key
        : null;
  if (keys.length === 0) return null;
  const itemState = (key: string) => ({
    open: key === openKey,
    onOpenChange: (open: boolean) => setChoice({ key, open }),
  });
  return (
    <ComposerSurface.Shelf
      tone="card"
      data-your-turn-card="true"
      // Answering is not a reason to open the message box on a phone.
      data-chat-composer-collapsed-controls="true"
    >
      {/* This conversation's own requests are announced with its turn. */}
      <span role="status" className="sr-only">
        {childApprovals.length > 0 ? (
          <T>
            Approval needed from <Var>{childApprovals[0]!.title}</Var>
          </T>
        ) : null}
      </span>
      <div className="max-h-[60dvh] overflow-y-auto">
        {question && questionKey !== null ? (
          <ComposerPendingUserInputPanel
            key={question.prompt.requestId}
            {...question}
            {...itemState(questionKey)}
            error={requestErrors[question.prompt.requestId] ?? null}
          />
        ) : null}
        {approvals.map((approval) => (
          <ApprovalRequest
            key={approval.requestId}
            approval={approval}
            cwd={cwd}
            {...itemState(approval.requestId)}
            responding={respondingRequestIds.includes(approval.requestId)}
            error={requestErrors[approval.requestId] ?? null}
            canOperate={canOperateThread}
            note={draftDeclines ? <T>Sending your message declines this request.</T> : null}
            answerRef={answerRef}
            keyHints={keyHints}
            onRespond={onRespondToApproval}
          />
        ))}
        {childApprovals.map((entry) => (
          <ChildApprovalRequest
            key={childApprovalKey(entry)}
            entry={entry}
            onOpenThread={onOpenThread}
            {...itemState(childApprovalKey(entry))}
            answerRef={answerRef}
            keyHints={keyHints}
          />
        ))}
      </div>
    </ComposerSurface.Shelf>
  );
}
