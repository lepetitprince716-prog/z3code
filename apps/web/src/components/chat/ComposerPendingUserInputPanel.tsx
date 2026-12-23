import { type RuntimeRequestId, type ScopedThreadRef } from "@t3tools/contracts";
import { markdownProseDirection, textDirection } from "~/textDirection";
import { questionText } from "@t3tools/client-runtime/contract-labels";
import { useGT, useMessages } from "gt-react";
import { memo, use, useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import { BackgroundThreadContext, HiddenThreadContext } from "./backgroundThread";
import { eventPathContainsSelector, INTERACTIVE_SELECTOR } from "./composerFocusRedirect";
import { type PendingUserInput } from "../../session-logic";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import { derivePendingUserInputProgress } from "../../pendingUserInput";
import { cn, isMacPlatform } from "~/lib/utils";
import { isEditableFocused } from "~/lib/editableFocus";
import { isInSideChatPane } from "~/lib/sideChatPane";
import ChatMarkdown from "../ChatMarkdown";
import { PendingQuestionActions, PendingQuestionOptions } from "./PendingQuestion";
import { RequestError, RequestGone, YourTurnActions, YourTurnItem } from "./YourTurnItem";

interface PendingUserInputPanelProps {
  prompt: PendingUserInput;
  cwd: string | undefined;
  threadRef: ScopedThreadRef;
  disabled?: boolean;
  isResponding: boolean;
  answers: Record<string, PendingUserInputDraftAnswer>;
  questionIndex: number;
  /** Whether the answer in place can go: on to the next question, or in when this is the last. */
  canAdvance: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  error: string | null;
  /** The question takes no typed answer, so the chosen option, or the first, holds the focus. */
  optionsOnly: boolean;
  onToggleOption: (questionId: string, optionValue: string) => void;
  onAdvance: () => void;
  onPrevious: () => void;
  onDismiss: (requestId: RuntimeRequestId) => void;
}

export const ComposerPendingUserInputPanel = memo(function ComposerPendingUserInputPanel({
  prompt,
  cwd,
  threadRef,
  disabled = false,
  isResponding,
  answers,
  questionIndex,
  canAdvance,
  open,
  onOpenChange,
  error,
  optionsOnly,
  onToggleOption,
  onAdvance,
  onPrevious,
  onDismiss,
}: PendingUserInputPanelProps) {
  const gt = useGT();
  const m = useMessages();
  // Message-mode requests remain answerable after their provider turn ends.
  const canRespond = prompt.responseCapability !== "not_resumable";
  const responseDisabled = disabled || isResponding || !canRespond;
  const optionListRef = useRef<HTMLDivElement>(null);
  // Keep question identity stable for its shortcut listener.
  const progress = derivePendingUserInputProgress(prompt.questions, answers, questionIndex);
  const activeQuestion = progress.activeQuestion;
  const customAnswerActive = progress.customAnswer.trim().length > 0;
  // Read before later hooks to preserve the question's compiler cache.
  const draftSelectedOptions = activeQuestion?.options.map(
    (option) =>
      !customAnswerActive && progress.selectedOptionValues.includes(option.value ?? option.label),
  );

  const selectOptionFromShortcut = useEffectEvent((index: number, optionValue: string) => {
    if (responseDisabled || !activeQuestion) return;
    onToggleOption(activeQuestion.id, optionValue);
    // Enter then sends it. With a typed answer allowed, typing goes on to the message box.
    if (!optionsOnly) return;
    const options = optionListRef.current?.querySelectorAll<HTMLElement>("[data-question-option]");
    options?.[index]?.focus();
  });
  const sendFromPage = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (!canAdvance || !draftSelectedOptions?.includes(true)) return;
    event.preventDefault();
    if (!event.repeat) onAdvance();
  });
  const inSideChat = use(BackgroundThreadContext);
  const hiddenThread = use(HiddenThreadContext);
  const shortcutOptionCount =
    activeQuestion && !responseDisabled && open && !hiddenThread
      ? Math.min(activeQuestion.options.length, 9)
      : 0;
  const answerBoxFocused = useSyncExternalStore(
    subscribeToDocumentFocus,
    inSideChat ? isSideAnswerBoxFocused : isMainAnswerBoxFocused,
  );
  const shortcutBadgePrefix =
    shortcutOptionCount > 0 && answerBoxFocused
      ? isMacPlatform(navigator.platform)
        ? "⌥"
        : "Alt+"
      : "";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes a document keydown listener for digits and Enter while a question is answerable
  useEffect(() => {
    if (!activeQuestion || shortcutOptionCount === 0) return;
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      const options = optionListRef.current;
      if (sideChatPaneOf(target) !== sideChatPaneOf(options)) return;
      // Focus starts in the answer box, where a bare digit types, so a modifier selects there.
      let digit: number;
      if (isComposerEditorElement(target)) {
        digit = answerBoxShortcutDigit(event);
      } else {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (isEditableFocused(target)) return;
        const layer =
          target instanceof HTMLElement &&
          target.closest(
            '[role="dialog"], [aria-modal="true"], [role="menu"], [role="combobox"], [data-slot$="popup"]',
          );
        // A narrow window shows a side chat in a sheet, which then holds this question too.
        if (layer && !layer.contains(options)) return;
        if (event.key === "Enter") {
          if (!event.shiftKey && !eventPathContainsSelector(event, INTERACTIVE_SELECTOR))
            sendFromPage(event);
          return;
        }
        digit = Number.parseInt(event.key, 10);
      }
      if (Number.isNaN(digit) || digit < 1 || digit > 9) return;
      const optionIndex = digit - 1;
      if (optionIndex >= activeQuestion.options.length) return;
      const option = activeQuestion.options[optionIndex];
      if (!option) return;
      event.preventDefault();
      if (event.repeat) return;
      selectOptionFromShortcut(optionIndex, option.value ?? option.label);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [activeQuestion, shortcutOptionCount]);

  if (!activeQuestion) {
    return null;
  }

  const shown = questionText(activeQuestion.question, m);
  const header = shown.label(activeQuestion.header);

  const promptDirection = markdownProseDirection(
    prompt.questions
      .flatMap((question) => [
        question.header,
        question.question,
        ...question.options.flatMap((option) => [option.label, option.description ?? ""]),
      ])
      .join(" "),
  );
  const questionTextAlign = promptDirection === "rtl" ? "text-right" : "text-left";
  const position =
    prompt.questions.length > 1 ? `${questionIndex + 1}/${prompt.questions.length}` : null;

  return (
    <YourTurnItem
      dir={promptDirection}
      open={open}
      onOpenChange={onOpenChange}
      data-pending-user-input-options={shortcutOptionCount > 0 ? shortcutOptionCount : undefined}
      title={
        open ? (
          <ChatMarkdown
            text={shown.question}
            cwd={cwd}
            threadRef={threadRef}
            lineBreaks
            className={cn("text-foreground", questionTextAlign)}
          />
        ) : (
          <span dir={textDirection(header)}>{header}</span>
        )
      }
      summary={shown.question}
      label={header ? <span dir={textDirection(header)}>{header}</span> : undefined}
      meta={position ?? undefined}
      hideLabel={gt`Hide the question and its options`}
      toggleProps={{ "data-pending-user-input-toggle": open ? "expanded" : "collapsed" }}
      actions={
        <YourTurnActions>
          <PendingQuestionActions
            onDismiss={prompt.dismissible ? () => onDismiss(prompt.requestId) : null}
            onPrevious={questionIndex > 0 ? onPrevious : null}
            onAdvance={onAdvance}
            canAdvance={canAdvance}
            answered={
              customAnswerActive ||
              progress.selectedOptionValues.length > 0 ||
              (progress.activeDraft?.attachmentCount ?? 0) > 0
            }
            isLastQuestion={progress.isLastQuestion}
            isResponding={isResponding}
            disabled={responseDisabled}
          />
        </YourTurnActions>
      }
    >
      <PendingQuestionOptions
        ref={optionListRef}
        question={activeQuestion}
        cwd={cwd}
        threadRef={threadRef}
        selected={draftSelectedOptions ?? []}
        disabled={responseDisabled}
        canAdvance={canAdvance}
        optionsOnly={optionsOnly}
        textAlign={questionTextAlign}
        shortcutBadgePrefix={shortcutBadgePrefix}
        keysApply={!disabled}
        onToggleOption={onToggleOption}
        onAdvance={onAdvance}
      />
      <div className="flex flex-col gap-1 px-4 pt-1 empty:hidden">
        {canRespond ? null : <RequestGone />}
        <RequestError error={error} />
      </div>
    </YourTurnItem>
  );
});

function isComposerEditorElement(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-testid="composer-editor"]') !== null;
}

const sideChatPaneOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest("[data-side-chat-pane]") : null;

function subscribeToDocumentFocus(onChange: () => void) {
  document.addEventListener("focusin", onChange);
  document.addEventListener("focusout", onChange);
  return () => {
    document.removeEventListener("focusin", onChange);
    document.removeEventListener("focusout", onChange);
  };
}

const isMainAnswerBoxFocused = () =>
  isComposerEditorElement(document.activeElement) && !isInSideChatPane(document.activeElement);
const isSideAnswerBoxFocused = () =>
  isComposerEditorElement(document.activeElement) && isInSideChatPane(document.activeElement);

// Option+digit, plus Control+digit on macOS; the digit comes from event.code. Numpad is excluded
// (Alt+numpad enters character codes on Windows). On macOS, Option+digit that types printable
// ASCII (UK `#`, German `[`) keeps typing; AZERTY Alt+Digit1 reports `&` off macOS and still picks.
function answerBoxShortcutDigit(event: globalThis.KeyboardEvent): number {
  if (event.metaKey || event.shiftKey) return Number.NaN;
  const isMac = isMacPlatform(navigator.platform);
  const optionDigit = event.altKey && !event.ctrlKey;
  const controlDigit = event.ctrlKey && !event.altKey && isMac;
  if (!optionDigit && !controlDigit) return Number.NaN;
  if (optionDigit && isMac && /^[!-/:-~]$/.test(event.key)) return Number.NaN;
  const match = /^Digit([1-9])$/.exec(event.code);
  return match ? Number(match[1]) : Number.NaN;
}
