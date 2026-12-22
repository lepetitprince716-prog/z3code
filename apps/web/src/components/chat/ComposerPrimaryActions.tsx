import {
  memo,
  useEffect,
  useState,
  type ComponentProps,
  type MouseEventHandler,
  type PointerEventHandler,
  type ReactNode,
} from "react";
import { useGT } from "gt-react";
import {
  ArrowUpIcon,
  CheckIcon,
  Minimize2Icon,
  PlayIcon,
  CornerUpRightIcon,
  ListPlusIcon,
} from "lucide-react";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { formatContextWindowTokens } from "~/lib/contextWindow";
import { isMacPlatform } from "~/lib/utils";
import { useShortcutModifierState } from "../../shortcutModifierState";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  alternateComposerDispatchAction,
  resolveComposerDispatchMode,
} from "@t3tools/client-runtime/state/composer-dispatch";

interface ComposerPrimaryActionsProps {
  canOperateThread: boolean;
  /** Set while the message box answers a question: what sending does, or that it cannot yet. */
  answering?: "submit" | "next" | "incomplete" | null;
  isRunning: boolean;
  canInterrupt: boolean;
  runId?: string | null;
  followUpBehavior?: "queue" | "steer";
  canSteer?: boolean;
  alternateShortcutLabel?: string | null;
  isSendBusy: boolean;
  /** A send is armed and waiting for its attachments to finish preparing or uploading. */
  isSendHeld?: boolean;
  sendDisabledReason: string | null;
  isEnvironmentUnavailable: boolean;
  isPreparingWorktree: boolean;
  hasSendableContent: boolean;
  canResume?: boolean;
  /** Resuming sends the queued message a stop left waiting. */
  resumeSendsQueued?: boolean;
  preserveComposerFocusOnPointerDown?: boolean;
  isEditingQueuedMessage?: boolean;
  onSubmitMessage?: MouseEventHandler<HTMLButtonElement>;
  onResume?: () => void;
  onInterrupt: () => void;
  compactBeforeSendTokens?: number | null;
  keepFullHistory?: boolean;
  onToggleKeepFullHistory?: () => void;
}

const STOP_PENDING_MAX_MS = 10_000;
// The action that takes Stop's place ignores clicks this long, so repeat Stop clicks can't resume.
const STOP_LANDED_CLICK_GUARD_MS = 500;

const preventPointerFocus: PointerEventHandler<HTMLElement> = (event) => {
  event.preventDefault();
};

type StopPhase = "pending" | "timedOut" | "landed" | null;

function useStopPhase(input: {
  runId: string | null;
  canInterrupt: boolean;
  canOperateThread: boolean;
}) {
  const { runId, canInterrupt, canOperateThread } = input;
  const [stopPhase, setStopPhase] = useState<StopPhase>(null);
  const [stopRunId, setStopRunId] = useState(runId);
  if (runId !== null && stopRunId !== runId) {
    setStopRunId(runId);
    setStopPhase(null);
  } else if (canOperateThread) {
    // Losing permission also clears canInterrupt; it does not acknowledge the stop.
    if ((stopPhase === "pending" || stopPhase === "timedOut") && !canInterrupt)
      setStopPhase("landed");
    else if (stopPhase === "landed" && canInterrupt) setStopPhase(null);
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timers that re-enable an unsettled Stop and end the landed click guard
  useEffect(() => {
    if (stopPhase === "pending") {
      const timeout = setTimeout(() => setStopPhase("timedOut"), STOP_PENDING_MAX_MS);
      return () => clearTimeout(timeout);
    }
    if (stopPhase === "landed") {
      const timeout = setTimeout(() => setStopPhase(null), STOP_LANDED_CLICK_GUARD_MS);
      return () => clearTimeout(timeout);
    }
  }, [stopPhase]);
  return [stopPhase, setStopPhase] as const;
}

/**
 * The round button at the end of the message box: send, resume and stop are all this one. It
 * widens to hold a word where the icon alone would leave a guess.
 */
function RoundAction({
  idle = false,
  word,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "size" | "variant" | "className"> & {
  /** Nothing to do yet, so it does not ask to be pressed. */
  idle?: boolean;
  word?: string | null;
}) {
  return (
    <Button
      size={word ? "round" : "icon-round"}
      variant={idle ? "secondary" : "default"}
      {...props}
    >
      {children}
      {word ? <span>{word}</span> : null}
    </Button>
  );
}

export const ComposerPrimaryActions = memo(function ComposerPrimaryActions({
  canOperateThread,
  answering = null,
  isRunning,
  canInterrupt,
  runId = null,
  followUpBehavior = "steer",
  canSteer = true,
  alternateShortcutLabel = null,
  isSendBusy,
  isSendHeld = false,
  sendDisabledReason,
  isEnvironmentUnavailable,
  isPreparingWorktree,
  hasSendableContent,
  canResume = false,
  resumeSendsQueued = false,
  preserveComposerFocusOnPointerDown = false,
  isEditingQueuedMessage = false,
  onSubmitMessage,
  onResume,
  onInterrupt,
  compactBeforeSendTokens = null,
  keepFullHistory = false,
  onToggleKeepFullHistory,
}: ComposerPrimaryActionsProps) {
  const gt = useGT();
  const formattingLocale = useFormattingLocale();
  const [stopPhase, setStopPhase] = useStopPhase({ runId, canInterrupt, canOperateThread });
  const pointerFocusProps = preserveComposerFocusOnPointerDown
    ? { onPointerDown: preventPointerFocus }
    : undefined;
  const shortcutModifiers = useShortcutModifierState();
  const isQueuing =
    !isEditingQueuedMessage &&
    resolveComposerDispatchMode({
      running: isRunning,
      activeTurnDefault: followUpBehavior,
      canSteer,
      alternateModifier: isMacPlatform(navigator.platform)
        ? shortcutModifiers.metaKey
        : shortcutModifiers.ctrlKey,
    }) === "queue";
  const alternateAction = alternateComposerDispatchAction(followUpBehavior);
  const isSendDisabled = !canOperateThread || sendDisabledReason !== null;

  const stopping = stopPhase === "pending";
  const stopButton = (
    <SharedTooltipTrigger
      key="interrupt"
      render={
        <RoundAction
          {...pointerFocusProps}
          disabled={!canOperateThread || stopping}
          onClick={() => {
            setStopPhase("pending");
            onInterrupt();
          }}
          aria-label={stopping ? gt`Stopping` : gt`Stop generation`}
        />
      }
      label={stopping ? gt`Stopping…` : gt`Stop generation`}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
        <rect x="1" y="1" width="10" height="10" rx="2" />
      </svg>
    </SharedTooltipTrigger>
  );
  const canStop = canInterrupt || stopping || stopPhase === "timedOut";
  if (canStop && !hasSendableContent && !isEditingQueuedMessage && !isSendHeld) return stopButton;

  // Stop keeps the right edge for the whole turn; sending appears beside it.
  const withStopButton = (action: ReactNode) => (
    <>
      {action}
      {canStop ? stopButton : null}
    </>
  );

  const showResume = canResume && !hasSendableContent && !isEditingQueuedMessage;

  const compactTokens =
    compactBeforeSendTokens !== null && !showResume && !isEditingQueuedMessage
      ? formatContextWindowTokens(compactBeforeSendTokens, formattingLocale)
      : null;
  const compactsBeforeSend = compactTokens !== null && !keepFullHistory;

  const submitLabel = showResume
    ? resumeSendsQueued
      ? gt`Send queued message`
      : gt`Resume thread`
    : answering !== null
      ? answering === "next"
        ? gt`Next question`
        : gt`Submit answer`
      : isEditingQueuedMessage
        ? gt`Update queued message`
        : compactsBeforeSend
          ? gt`Compact and send`
          : isQueuing
            ? gt`Queue message`
            : isRunning
              ? gt`Steer message`
              : gt`Submit message`;
  const submitStatus = isEnvironmentUnavailable
    ? gt`Workstation disconnected`
    : isSendHeld
      ? gt`Sending when ready`
      : (sendDisabledReason ??
        (isPreparingWorktree
          ? gt`Preparing worktree`
          : isSendBusy
            ? isEditingQueuedMessage
              ? gt`Updating queued message`
              : gt`Submitting message`
            : null));
  const modifier = isMacPlatform(navigator.platform) ? "⌘" : "Ctrl";
  const dispatchTooltip =
    alternateAction === "queue"
      ? alternateShortcutLabel
        ? gt`Click to steer, ${{ modifier }}-click or ${{ shortcut: alternateShortcutLabel }} to queue`
        : gt`Click to steer, ${{ modifier }}-click to queue`
      : alternateShortcutLabel
        ? gt`Click to queue, ${{ modifier }}-click or ${{ shortcut: alternateShortcutLabel }} to steer`
        : gt`Click to queue, ${{ modifier }}-click to steer`;
  const followsUp = answering === null && isRunning && !isEditingQueuedMessage;
  const submitTooltip =
    submitStatus ??
    (compactsBeforeSend
      ? gt`Summarize ${{ tokens: compactTokens }} tokens of history, then send`
      : followsUp && canSteer
        ? dispatchTooltip
        : submitLabel);

  const word = showResume
    ? resumeSendsQueued
      ? gt`Send queued message`
      : gt({ context: "verb, continue a stopped conversation" })`Resume`
    : isEditingQueuedMessage
      ? gt({ context: "verb, save the edited queued message" })`Update`
      : !followsUp
        ? null
        : isQueuing
          ? gt({ context: "verb, send after the running turn" })`Queue`
          : gt({ context: "verb, send into the running turn" })`Steer`;
  const isBusyOrHeld = isSendBusy || isSendHeld;
  const cannotSend =
    isSendDisabled ||
    isEnvironmentUnavailable ||
    answering === "incomplete" ||
    (!hasSendableContent && !showResume);
  const sendButton = (
    <RoundAction
      type={showResume ? "button" : "submit"}
      {...pointerFocusProps}
      onClick={(event) => {
        if (stopPhase === "landed") {
          event.preventDefault();
          return;
        }
        if (showResume) onResume?.();
        else onSubmitMessage?.(event);
      }}
      idle={cannotSend && !isBusyOrHeld}
      word={word}
      disabled={isBusyOrHeld || cannotSend}
      aria-label={submitStatus ?? submitLabel}
      aria-busy={isBusyOrHeld || undefined}
    >
      {isBusyOrHeld ? (
        <Spinner size="sm" aria-hidden="true" />
      ) : showResume ? (
        <PlayIcon className="fill-current" aria-hidden="true" />
      ) : isEditingQueuedMessage ? (
        <CheckIcon aria-hidden="true" />
      ) : followsUp && isQueuing ? (
        <ListPlusIcon aria-hidden="true" />
      ) : followsUp ? (
        <CornerUpRightIcon aria-hidden="true" />
      ) : (
        <ArrowUpIcon aria-hidden="true" />
      )}
    </RoundAction>
  );

  const submit = (
    <Tooltip key="submit">
      <TooltipTrigger render={<span className="inline-flex" />}>{sendButton}</TooltipTrigger>
      <TooltipPopup>{submitTooltip}</TooltipPopup>
    </Tooltip>
  );
  if (compactTokens === null) return withStopButton(submit);

  return withStopButton(
    <div data-chat-composer-compact-send="true" className="flex items-center gap-2">
      <SharedTooltipTrigger
        render={
          <Button
            size="sm"
            variant="ghost-muted"
            {...pointerFocusProps}
            aria-pressed={!keepFullHistory}
            aria-label={gt`Compact ${{ tokens: compactTokens }} tokens of history before sending`}
            disabled={!canOperateThread}
            onClick={onToggleKeepFullHistory}
          />
        }
        label={
          <>
            <div>
              {keepFullHistory
                ? gt`Next send keeps all ${{ tokens: compactTokens }} tokens.`
                : gt`Next send compacts ${{ tokens: compactTokens }} tokens first.`}
            </div>
            <div>
              {keepFullHistory ? gt`Click to compact first` : gt`Click to keep full history`}
            </div>
          </>
        }
      >
        <Minimize2Icon aria-hidden="true" />
        <span className="@max-[480px]/composer-surface:hidden">
          {keepFullHistory
            ? gt({ context: "keep full history instead of compacting" })`Keep`
            : gt({ context: "verb, compact history before sending" })`Compact`}
        </span>
        <span className="tabular-nums">{compactTokens}</span>
      </SharedTooltipTrigger>
      {submit}
    </div>,
  );
});
