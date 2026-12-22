import { useAtomValue } from "@effect/atom-react";
import { questionText } from "@t3tools/client-runtime/contract-labels";
import { THREAD_STATES } from "@t3tools/client-runtime/state/thread-status";
import type { WaitingRow } from "@t3tools/client-runtime/state/waiting-items";
import {
  AuthOrchestrationOperateScope,
  type ProviderApprovalDecision,
  type RuntimeRequestId,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import type { MessageResolver } from "../../i18n/messages";
import { cn } from "../../lib/utils";
import type { PendingApproval, PendingUserInput } from "../../session-logic";
import { useProject } from "../../state/entities";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope, useEnvironmentScopeDenied } from "../../state/session";
import ChatMarkdown from "../ChatMarkdown";
import { APPROVAL_COPY, APPROVAL_KEY_GUARD_MS, approvalDetail } from "../chat/approvalRequest";
import { ApprovalText } from "../chat/ApprovalText";
import {
  approvalOptions,
  ComposerPendingApprovalActions,
} from "../chat/ComposerPendingApprovalActions";
import { PendingQuestionActions, PendingQuestionOptions } from "../chat/PendingQuestion";
import {
  usePendingThreadRequests,
  usePendingUserInputDraft,
} from "../chat/usePendingThreadRequests";
import type { ApprovalKeyHints } from "../chat/YourTurnCard";
import { RequestError, RequestGone, WhyAsked } from "../chat/YourTurnItem";
import { ShortRelativeTime } from "../ThreadStateMark";
import { Button, InlineButton } from "../ui/button";
import { Textarea } from "../ui/textarea";

/** What the keys do to the entry that has them. */
export interface InboxAnswerHandle {
  readonly answer: (decision: "accept" | "decline") => void;
  /** False when the entry has no such option. */
  readonly choose: (optionIndex: number) => boolean;
}

interface EntryProps {
  readonly row: WaitingRow;
  readonly active: boolean;
  /** A settled entry down to its line. Until then it keeps its room under the pointer. */
  readonly folded: boolean;
  /** The workstation's name, when there are several. */
  readonly environmentLabel: string | null;
  readonly keyHints: ApprovalKeyHints;
  readonly answerRef: Ref<InboxAnswerHandle>;
  /** An answer is on its way, so the keyboard moves on. */
  readonly onAnswer: () => void;
  readonly onOpenThread: () => void;
}

export function InboxEntry({ onActivate, ...props }: EntryProps & { onActivate: () => void }) {
  const { row, active, folded } = props;
  const settled = row.outcome !== null;
  const { kind } = row.item.ask;
  return (
    <div
      role="group"
      aria-label={row.item.title}
      tabIndex={active ? 0 : -1}
      data-entry
      data-active={active ? "" : undefined}
      data-settled={settled ? "" : undefined}
      className={cn(
        "group/entry focus-ring relative shrink-0 rounded-xl transition-colors duration-120 data-active:bg-muted not-data-active:[&_[data-answers]_[data-key-hint]]:hidden not-data-active:[&_[data-question-option]_[data-key-hint]]:invisible",
        settled && "min-h-8",
      )}
      onFocusCapture={(event) => {
        // Activating shows the keys on the answers, which must not move one from under a press.
        // Options keep the room for theirs.
        const pressed =
          event.target.closest("[data-answers]") && !event.target.matches(":focus-visible");
        if (!settled && !pressed) onActivate();
      }}
    >
      {settled ? <SettledLine row={row} onOpenThread={props.onOpenThread} /> : null}
      <div
        inert={settled}
        className={cn(
          "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
          folded ? "grid-rows-[0fr]" : "grid-rows-[1fr]",
          settled && "invisible",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-col p-4 pt-3">
            <EntryHeader {...props} />
            {kind === "approval" || kind === "question" ? (
              <RequestEntry {...props} />
            ) : (
              <OpenEntry {...props} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function EntryHeader({ row, environmentLabel, onOpenThread }: EntryProps) {
  const { item } = row;
  const project = useProject({
    environmentId: item.thread.environmentId,
    projectId: item.projectId,
  });
  return (
    <div className="flex items-start gap-4 text-xs">
      <div className="flex min-w-0 flex-1 flex-col">
        <button
          type="button"
          className="focus-ring relative max-w-full cursor-pointer self-start truncate rounded-sm text-start text-muted-foreground text-xs underline-offset-2 hover:text-foreground hover:underline pointer-coarse:after:absolute pointer-coarse:after:-inset-y-2.5 pointer-coarse:after:inset-x-0"
          onClick={onOpenThread}
        >
          {item.title}
        </button>
        {item.parentTitle === null ? null : (
          <span className="truncate text-muted-foreground">
            <T>
              For <Var>{item.parentTitle}</Var>
            </T>
          </span>
        )}
      </div>
      <span className="flex max-w-2/5 shrink-0 gap-2 text-secondary-label tabular-nums">
        <span className="min-w-0 truncate">
          {[project?.title, environmentLabel].filter(Boolean).join(" · ")}
        </span>
        <span className="shrink-0">
          <ShortRelativeTime timestamp={item.since} />
        </span>
      </span>
    </div>
  );
}

/** What is asked, the request itself, and the answers in one row under it. */
function EntryBody({
  title,
  note,
  actions,
  children,
}: {
  title: ReactNode;
  note?: ReactNode;
  actions: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <div className="mt-1 text-foreground text-sm wrap-anywhere">{title}</div>
      {children}
      <div className="mt-3 flex min-h-11 items-center gap-3 sm:min-h-8 pointer-coarse:min-h-10 @max-[480px]/composer-surface:flex-col @max-[480px]/composer-surface:items-stretch">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1 text-muted-foreground text-xs empty:hidden">
          {note}
        </div>
        <div
          data-answers
          className="ms-auto flex min-w-0 items-stretch gap-2 empty:hidden @max-[480px]/composer-surface:ms-0"
        >
          {actions}
        </div>
      </div>
    </>
  );
}

/** Why this entry cannot be answered from here, or null when it can. */
function useAnswerObstacle({ row, environmentLabel }: EntryProps): string | null {
  const gt = useGT();
  const { environmentId } = row.item.thread;
  const phase = useAtomValue(environmentPresentations.connectionPhaseAtom(environmentId));
  const denied = useEnvironmentScopeDenied(environmentId, AuthOrchestrationOperateScope);
  if (phase === "connecting" || phase === "reconnecting") return gt`Reconnecting…`;
  if (phase !== "connected") {
    const environment = environmentLabel ?? gt`The workstation`;
    return gt`${{ environment }} is offline`;
  }
  return denied ? gt`This connection cannot answer requests.` : null;
}

/** A plan, or something only the thread can show: the one thing to do is to open it. */
function OpenEntry(props: EntryProps) {
  const gt = useGT();
  const m = useMessages();
  const { ask } = props.row.item;
  useImperativeHandle(props.active ? props.answerRef : undefined, () => ({
    answer: () => {},
    choose: () => false,
  }));
  return (
    <EntryBody
      title={
        ask.kind === "plan"
          ? m(THREAD_STATES.plan.label)
          : ((ask.kind === "action" ? ask.description : null) ??
            gt`One step in this thread is yours to do.`)
      }
      note={useAnswerObstacle(props)}
      actions={
        <Button
          size="multiline-touch"
          className="@max-[480px]/composer-surface:flex-1"
          onClick={props.onOpenThread}
        >
          {ask.kind === "plan" ? <T>Read the plan</T> : <T>Open thread</T>}
        </Button>
      }
    />
  );
}

function RequestEntry(props: EntryProps) {
  const { item, approval, question } = props.row;
  const { thread } = item;
  const obstacle = useAnswerObstacle(props);
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const supportsQuestionAttachments = useAtomValue(
    serverEnvironment.configValueAtom(thread.environmentId),
    (config) => config !== null,
  );
  const setComposerDraftPrompt = useComposerDraftStore((store) => store.setPrompt);
  const promptRef = useRef("");
  const composerRef = useRef(null);
  const requests = usePendingThreadRequests({
    environmentId: thread.environmentId,
    activeThreadId: thread.threadId,
    pendingRequests: {
      approvals: approval === null ? [] : [approval],
      userInputs: question === null ? [] : [question],
    },
    supportsQuestionAttachments,
    composerDraftTarget: thread,
    setComposerDraftPrompt,
    promptRef,
    composerRef,
  });
  const armedAt = useRef(0);
  const shown = approval !== null || question !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- times the key guard from the frame the entry got the keyboard in
  useLayoutEffect(() => {
    if (props.active && shown) armedAt.current = performance.now();
  }, [props.active, shown]);
  const shared = {
    ...props,
    requests,
    obstacle,
    canAnswer: canOperate && props.row.outcome === null,
    isArmed: () => performance.now() - armedAt.current >= APPROVAL_KEY_GUARD_MS,
  };
  if (approval !== null) return <ApprovalEntry {...shared} approval={approval} />;
  if (question !== null) return <QuestionEntry {...shared} question={question} />;
  return <LoadingEntry {...props} obstacle={obstacle} />;
}

/** How long the entries below a question wait for its height. */
const MEASURE_MS = 1_000;

/** The room the request will take, so nothing moves when it arrives. */
function LoadingEntry({ row, obstacle }: EntryProps & { obstacle: string | null }) {
  const m = useMessages();
  const [late, setLate] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer brings back the entries below a question that does not load
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), MEASURE_MS);
    return () => clearTimeout(timer);
  }, []);
  const { ask } = row.item;
  const title =
    ask.kind === "approval"
      ? m(APPROVAL_COPY[ask.requestKind].title)
      : m(THREAD_STATES.input.label);
  return (
    <EntryBody title={title} note={obstacle} actions={null}>
      {obstacle !== null ? null : ask.kind === "approval" ? (
        <div className="mt-2 h-14 rounded-md bg-muted group-data-active/entry:bg-background" />
      ) : (
        // Three options; entries below wait for the real height rather than move.
        <div data-unmeasured={late ? undefined : ""} className="h-31.5 sm:h-25.5" />
      )}
    </EntryBody>
  );
}

type RequestProps = EntryProps & {
  readonly requests: ReturnType<typeof usePendingThreadRequests>;
  readonly obstacle: string | null;
  readonly canAnswer: boolean;
  readonly isArmed: () => boolean;
};

function useWorkingFolder({ item }: WaitingRow): string | null {
  const project = useProject({
    environmentId: item.thread.environmentId,
    projectId: item.projectId,
  });
  return item.worktreePath ?? project?.workspaceRoot ?? null;
}

function ApprovalEntry({
  row,
  active,
  keyHints,
  answerRef,
  onAnswer,
  approval,
  requests,
  obstacle,
  canAnswer,
  isArmed,
}: RequestProps & { approval: PendingApproval }) {
  const m = useMessages();
  const cwd = useWorkingFolder(row);
  const [clipped, setClipped] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const copy = APPROVAL_COPY[approval.requestKind];
  const live = approval.responseCapability === "live";
  const enabled = canAnswer && live && !requests.respondingRequestIds.includes(approval.requestId);
  const respond = (requestId: RuntimeRequestId, decision: ProviderApprovalDecision) => {
    onAnswer();
    return requests.onRespondToApproval(requestId, decision);
  };
  useImperativeHandle(active ? answerRef : undefined, () => ({
    answer: (decision) => {
      if (!enabled || obstacle !== null || !isArmed()) return;
      if (approvalOptions(approval.options, m).some((option) => option.decision === decision))
        void respond(approval.requestId, decision);
    },
    choose: () => false,
  }));
  const error = requests.requestErrors[approval.requestId] ?? null;
  const facts = [approval.appName, approval.reason].filter(Boolean).join(" · ");
  return (
    <EntryBody
      title={
        <div className="flex items-start gap-4">
          <p
            ref={(line) => {
              if (line && line.scrollWidth > line.clientWidth) setClipped(true);
            }}
            className={cn("min-w-0 flex-1", !expanded && "truncate")}
          >
            {m(copy.title)}
            {facts ? <span className="ms-2 select-text text-muted-foreground">{facts}</span> : null}
          </p>
          {clipped && !expanded ? (
            <InlineButton
              tone="muted"
              className="relative shrink-0 pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
              onClick={() => setExpanded(true)}
            >
              <T>Show all</T>
            </InlineButton>
          ) : null}
        </div>
      }
      note={
        obstacle ?? (
          <>
            {live ? null : <RequestGone />}
            <RequestError error={error} />
            {approval.fullAccessOverride ? (
              <WhyAsked override={approval.fullAccessOverride} />
            ) : null}
          </>
        )
      }
      actions={
        live && obstacle === null ? (
          <ComposerPendingApprovalActions
            requestId={approval.requestId}
            disabled={!enabled}
            options={approval.options}
            keyHints={keyHints}
            onRespondToApproval={respond}
          />
        ) : null
      }
    >
      {/* The same room whatever it says, so entries keep their places as their requests arrive. */}
      <div
        className={cn(
          "mt-2 flex flex-col rounded-md bg-muted px-3 py-2 group-data-active/entry:bg-background",
          !expanded && "h-14 overflow-hidden",
        )}
      >
        <ApprovalText
          text={approvalDetail(approval, cwd, m)}
          label={m(copy.detailLabel)}
          className={expanded ? "max-h-[40dvh]" : cn("max-h-full", clipped && "mask-b-from-40%")}
          onClipped={(next) => {
            if (next) setClipped(true);
          }}
        />
      </div>
    </EntryBody>
  );
}

function QuestionEntry({
  row,
  active,
  answerRef,
  onAnswer,
  question: request,
  requests,
  obstacle,
  canAnswer,
  isArmed,
}: RequestProps & { question: PendingUserInput }) {
  const gt = useGT();
  const m = useMessages();
  const cwd = useWorkingFolder(row) ?? undefined;
  const { thread } = row.item;
  const draft = usePendingUserInputDraft({
    environmentId: thread.environmentId,
    activeThreadId: thread.threadId,
    activePendingUserInput: requests.activePendingUserInput,
    supportsQuestionAttachments: true,
  });
  const optionsRef = useRef<HTMLDivElement>(null);
  const progress = draft.activePendingProgress;
  const question = progress?.activeQuestion ?? null;
  const responding = requests.activePendingIsResponding;
  const live = request.responseCapability !== "not_resumable";
  const enabled = canAnswer && live && !responding;
  const canAdvance =
    progress !== null &&
    (progress.isLastQuestion ? draft.activePendingResolvedAnswers !== null : progress.canAdvance);
  const advance = () => {
    if (!enabled || !canAdvance) return;
    if (progress.isLastQuestion) onAnswer();
    requests.onAdvanceActivePendingUserInput();
  };
  const toggle = (questionId: string, value: string) =>
    requests.onSelectActivePendingUserInputOption(questionId, value);
  useImperativeHandle(active ? answerRef : undefined, () => ({
    answer: (decision) => {
      if (decision === "accept" && obstacle === null && isArmed()) advance();
    },
    choose: (index) => {
      const option = question?.options[index];
      if (!question || !option || !enabled || obstacle !== null) return false;
      toggle(question.id, option.value ?? option.label);
      // Enter then sends it, as it does above the message box.
      optionsRef.current
        ?.querySelectorAll<HTMLElement>("[data-question-option]")
        [index]?.focus({ preventScroll: true });
      return true;
    },
  }));
  if (progress === null || question === null) return null;
  const typed = progress.customAnswer.trim() !== "";
  const typedAllowed = question.allowCustomAnswer !== false;
  return (
    <EntryBody
      title={
        <ChatMarkdown
          text={questionText(question.question, m).question}
          cwd={cwd}
          threadRef={thread}
          lineBreaks
          className="text-sm"
        />
      }
      note={
        obstacle ?? (
          <>
            {live ? null : <RequestGone />}
            <RequestError error={requests.requestErrors[request.requestId] ?? null} />
            {request.questions.length > 1 ? (
              <span className="tabular-nums">
                {`${progress.questionIndex + 1}/${request.questions.length}`}
              </span>
            ) : null}
          </>
        )
      }
      actions={
        obstacle === null ? (
          <PendingQuestionActions
            onDismiss={
              request.dismissible
                ? () => {
                    onAnswer();
                    void requests.onDismissUserInput(request.requestId);
                  }
                : null
            }
            onPrevious={
              progress.questionIndex > 0 ? requests.onPreviousActivePendingUserInputQuestion : null
            }
            onAdvance={advance}
            canAdvance={canAdvance}
            isLastQuestion={progress.isLastQuestion}
            isResponding={responding && live}
            disabled={!enabled}
          />
        ) : null
      }
    >
      {question.options.length > 0 ? (
        <div className="-mx-4">
          <PendingQuestionOptions
            ref={optionsRef}
            question={question}
            cwd={cwd}
            threadRef={thread}
            selected={question.options.map(
              (option) =>
                !typed && progress.selectedOptionValues.includes(option.value ?? option.label),
            )}
            disabled={!enabled || obstacle !== null}
            canAdvance={canAdvance}
            optionsOnly={false}
            onToggleOption={toggle}
            onAdvance={advance}
          />
        </div>
      ) : null}
      {typedAllowed ? (
        <Textarea
          rows={1}
          className="mt-2"
          aria-label={gt`Your answer`}
          placeholder={
            question.options.length > 0 ? gt`Or type your own answer` : gt`Type your answer`
          }
          value={progress.customAnswer}
          disabled={!enabled || obstacle !== null}
          onChange={(event) =>
            requests.onChangeActivePendingUserInputCustomAnswer(
              question.id,
              event.currentTarget.value,
            )
          }
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            event.preventDefault();
            if (!event.repeat) advance();
          }}
        />
      ) : null}
    </EntryBody>
  );
}

const NO_LONGER_WAITING = msg("No longer waiting");

function settledText(row: WaitingRow, cwd: string | null, resolve: MessageResolver): string {
  const request = (
    row.approval
      ? approvalDetail(row.approval, cwd, resolve)
      : (row.question?.questions[0]?.question ?? "")
  )
    .trim()
    .replace(/\s+/g, " ");
  switch (row.outcome?.kind) {
    case "approved":
      return resolve(msg`Approved · ${{ request }}`);
    case "declined":
      return resolve(msg`Declined · ${{ request }}`);
    case "answered":
      return resolve(msg`Answered · ${{ answer: row.outcome.answer }}`);
    default:
      return request === ""
        ? resolve(NO_LONGER_WAITING)
        : resolve(msg`No longer waiting · ${{ request }}`);
  }
}

function SettledLine({ row, onOpenThread }: { row: WaitingRow; onOpenThread: () => void }) {
  const m = useMessages();
  const cwd = useWorkingFolder(row);
  return (
    <button
      type="button"
      className="focus-ring absolute inset-x-0 top-0 flex h-8 cursor-pointer items-center gap-4 rounded-lg px-4 text-start text-muted-foreground text-sm hover:text-foreground"
      onClick={onOpenThread}
    >
      <span className="min-w-0 flex-1 truncate">{settledText(row, cwd, m)}</span>
      <span className="max-w-2/5 shrink-0 truncate text-secondary-label text-xs">
        {row.item.title}
      </span>
    </button>
  );
}
