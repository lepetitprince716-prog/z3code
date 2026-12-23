import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProviderApprovalDecision,
  type RuntimeRequestId,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import type { ChildThreadApproval } from "@t3tools/client-runtime/state/thread-requests";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { T, useGT, useMessages, Var } from "gt-react";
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
import { APPROVAL_COPY, APPROVAL_KEY_GUARD_MS, approvalDetail } from "./approvalRequest";
import { ApprovalText } from "./ApprovalText";
import { approvalOptions, ComposerPendingApprovalActions } from "./ComposerPendingApprovalActions";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { ComposerSurface } from "./ComposerSurface";
import { suppressHeldKey } from "./suppressHeldKey";
import { RequestError, RequestGone, WhyAsked, YourTurnActions, YourTurnItem } from "./YourTurnItem";

export interface ApprovalAnswerHandle {
  /** Does nothing while the open request does not take this answer. */
  readonly answer: (decision: "accept" | "decline") => void;
}

export interface ApprovalKeyHints {
  readonly accept: string | null;
  readonly decline: string | null;
}

/** The kinds whose text is a command or paths. */
const CODE_REQUESTS: ReadonlySet<PendingApproval["requestKind"]> = new Set([
  "command",
  "file-change",
  "file-read",
]);

interface ApprovalRequestProps {
  readonly approval: PendingApproval;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly answerRef: Ref<ApprovalAnswerHandle>;
  /** Null when another request has the keys. */
  readonly keyHints: ApprovalKeyHints | null;
  /** False for as long as the message box needs the keys itself. */
  readonly keysApply: boolean;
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
  keysApply,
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
  const detail = approvalDetail(approval, cwd, m);
  const openedAt = useRef(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- times the guard from the frame the request opened in
  useLayoutEffect(() => {
    if (open) openedAt.current = performance.now();
  }, [open]);
  const keysSince = useRef(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- times the keys from the frame they began to answer in, such as after the message box was cleared
  useLayoutEffect(() => {
    if (open && keysApply) keysSince.current = performance.now();
  }, [open, keysApply]);
  const respond = async (requestId: RuntimeRequestId, decision: ProviderApprovalDecision) => {
    if (performance.now() - openedAt.current < APPROVAL_KEY_GUARD_MS) return;
    await onRespond(requestId, decision);
  };
  useImperativeHandle(open ? answerRef : undefined, () => ({
    answer: (decision) => {
      if (!canAnswer || performance.now() - keysSince.current < APPROVAL_KEY_GUARD_MS) return;
      if (approvalOptions(approval.options, m).some((option) => option.decision === decision))
        void respond(approval.requestId, decision);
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
      summaryIsCode={CODE_REQUESTS.has(approval.requestKind)}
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
      actions={
        live ? (
          <YourTurnActions note={note}>
            <ComposerPendingApprovalActions
              requestId={approval.requestId}
              disabled={!canAnswer}
              options={approval.options}
              keyHints={canOperate ? keyHints : null}
              keysApply={keysApply}
              onRespondToApproval={respond}
            />
          </YourTurnActions>
        ) : (
          <div className="h-3 shrink-0" />
        )
      }
    >
      <div className="flex flex-col items-start gap-2 px-4 pt-2 *:max-w-full">
        <div className="w-full rounded-md bg-muted px-3 py-2">
          <ApprovalText
            text={detail}
            label={m(copy.detailLabel)}
            className="max-h-[round(down,min(10rem,20dvh),--spacing(5))]"
          />
        </div>
        {approval.appName ? (
          <p className="text-foreground text-sm wrap-anywhere">{approval.appName}</p>
        ) : null}
        {approval.reason ? (
          <p className="select-text text-muted-foreground text-sm wrap-anywhere">
            {approval.reason}
          </p>
        ) : null}
        {approval.fullAccessOverride ? <WhyAsked override={approval.fullAccessOverride} /> : null}
        {live ? null : <RequestGone child={source !== null} />}
        <RequestError error={error} />
      </div>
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
  const m = useMessages();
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
          setError(thrownErrorMessage(failure, m) ?? gt`Couldn't submit approval decision.`);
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
  keysApply,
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
  keysApply: boolean;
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
  const declineNote = !draftDeclines ? null : approvals.length > 1 ? (
    <T>Sending your message declines these requests.</T>
  ) : (
    <T>Sending your message declines this request.</T>
  );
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
      className="min-h-0 shrink"
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.repeat)
          suppressHeldKey(event.key, event.currentTarget.closest("[data-chat-composer-overlay]"));
      }}
    >
      {/* This conversation's own requests are announced with its turn. */}
      <span role="status" className="sr-only">
        {childApprovals.length > 0 ? (
          <T>
            Approval needed from <Var>{childApprovals[0]!.title}</Var>
          </T>
        ) : null}
      </span>
      <div className="flex max-h-[60dvh] flex-col overflow-y-auto">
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
            note={declineNote}
            answerRef={answerRef}
            keyHints={keyHints}
            keysApply={keysApply}
            onRespond={onRespondToApproval}
          />
        ))}
        {approvals.length > 0 && !approvals.some(({ requestId }) => requestId === openKey) ? (
          <p className="shrink-0 px-4 pt-1 pb-2 text-muted-foreground text-xs empty:hidden">
            {declineNote}
          </p>
        ) : null}
        {childApprovals.map((entry) => (
          <ChildApprovalRequest
            key={childApprovalKey(entry)}
            entry={entry}
            onOpenThread={onOpenThread}
            {...itemState(childApprovalKey(entry))}
            answerRef={answerRef}
            keyHints={keyHints}
            keysApply={keysApply}
          />
        ))}
      </div>
    </ComposerSurface.Shelf>
  );
}
