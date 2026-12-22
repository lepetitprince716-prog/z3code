import { type RuntimeRequestId, type ScopedThreadRef } from "@t3tools/contracts";
import { markdownProseDirection, textDirection } from "~/textDirection";
import { questionText } from "@t3tools/client-runtime/contract-labels";
import { T, useGT, useMessages } from "gt-react";
import { memo, use, useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import { BackgroundThreadContext } from "./backgroundThread";
import { type PendingUserInput } from "../../session-logic";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import { derivePendingUserInputProgress } from "../../pendingUserInput";
import { CheckboxMark } from "../ui/checkbox";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { cn, isMacPlatform } from "~/lib/utils";
import { isEditableFocused } from "~/lib/editableFocus";
import { isInSideChatPane } from "~/lib/sideChatPane";
import ChatMarkdown from "../ChatMarkdown";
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
  /** The question takes no typed answer, so its first option holds the focus. */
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
  const backgroundThread = use(BackgroundThreadContext);
  const shortcutOptionCount =
    activeQuestion && !responseDisabled && open && !backgroundThread
      ? Math.min(activeQuestion.options.length, 9)
      : 0;
  const answerBoxFocused = useSyncExternalStore(subscribeToDocumentFocus, isAnswerBoxFocused);
  const shortcutBadgePrefix =
    shortcutOptionCount > 0 && answerBoxFocused
      ? isMacPlatform(navigator.platform)
        ? "⌥"
        : "Alt+"
      : "";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes a document keydown listener for digit shortcuts while a question is answerable
  useEffect(() => {
    if (!activeQuestion || shortcutOptionCount === 0) return;
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (isInSideChatPane(target)) return;
      // Focus starts in the answer box, where a bare digit types, so a modifier selects there.
      let digit: number;
      if (isComposerEditorElement(target)) {
        digit = answerBoxShortcutDigit(event);
      } else {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (isEditableFocused(target)) return;
        if (
          target instanceof HTMLElement &&
          target.closest(
            '[role="dialog"], [aria-modal="true"], [role="menu"], [role="combobox"], [data-slot$="popup"]',
          )
        ) {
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
      meta={open ? [header, position].filter(Boolean).join(" · ") : (position ?? undefined)}
      hideLabel={gt`Hide the question and its options`}
      toggleProps={{ "data-pending-user-input-toggle": open ? "expanded" : "collapsed" }}
    >
      <div ref={optionListRef} className="flex flex-col px-2 pt-1.5 wrap-anywhere">
        {activeQuestion.options.map((option, index) => {
          const optionValue = option.value ?? option.label;
          const isSelected = draftSelectedOptions?.[index] === true;
          // The h-5 slots match the label's line box, so the indicator and shortcut stay on its first line.
          return (
            // The preview sits outside the button: it can hold links.
            <div key={`${activeQuestion.id}:${optionValue}`}>
              <button
                type="button"
                aria-pressed={isSelected}
                disabled={responseDisabled}
                data-question-option
                data-workspace-focus-default={optionsOnly && index === 0 ? "" : undefined}
                onClick={() => onToggleOption(activeQuestion.id, optionValue)}
                onKeyDown={(event) => {
                  // Space still clears the option; Enter on a chosen one sends it.
                  if (event.key !== "Enter" || !isSelected || !canAdvance) return;
                  event.preventDefault();
                  if (!event.repeat) onAdvance();
                }}
                className={cn(
                  questionTextAlign,
                  "flex min-h-11 w-full cursor-pointer items-start gap-2.5 rounded-md px-2 py-3 text-foreground outline-none transition-colors duration-120 hover:bg-accent focus-visible:bg-accent disabled:cursor-default disabled:text-muted-foreground disabled:hover:bg-transparent sm:min-h-8 sm:py-1.5 pointer-coarse:min-h-10 pointer-coarse:py-2.5",
                  isSelected && "bg-accent",
                )}
              >
                <span className="flex h-5 shrink-0 items-center">
                  {activeQuestion.multiSelect ? (
                    <CheckboxMark checked={isSelected} />
                  ) : (
                    <OptionRadio checked={isSelected} />
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium text-sm" dir={textDirection(option.label)}>
                    {shown.label(option.label)}
                  </span>
                  {option.description && option.description !== option.label ? (
                    <span
                      className="text-muted-foreground text-xs"
                      dir={textDirection(option.description)}
                    >
                      {shown.label(option.description)}
                    </span>
                  ) : null}
                </span>
                {index < 9 ? (
                  <span className="flex h-5 shrink-0 items-center pointer-coarse:hidden">
                    <Kbd>{`${shortcutBadgePrefix}${index + 1}`}</Kbd>
                  </span>
                ) : null}
              </button>
              {option.preview ? (
                <ChatMarkdown
                  text={option.preview}
                  cwd={cwd}
                  threadRef={threadRef}
                  lineBreaks
                  className="ps-9 pe-2 pb-1.5 text-muted-foreground text-xs"
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="flex flex-col gap-1 px-4 pt-1 empty:hidden">
        {canRespond ? null : <RequestGone />}
        <RequestError error={error} />
      </div>
      <YourTurnActions>
        {prompt.dismissible ? (
          <Button
            size="multiline-touch"
            variant="ghost-muted"
            className="@max-[480px]/composer-surface:flex-1"
            aria-label={gt`Dismiss question without answering`}
            disabled={isResponding}
            data-pending-user-input-dismiss
            onClick={() => onDismiss(prompt.requestId)}
          >
            <T context="verb, closes a question without answering it">Dismiss</T>
          </Button>
        ) : null}
        {questionIndex > 0 ? (
          <Button
            size="multiline-touch"
            variant="outline"
            className="@max-[480px]/composer-surface:flex-1"
            disabled={responseDisabled}
            onClick={onPrevious}
          >
            <T context="button that goes to the previous question">Previous</T>
          </Button>
        ) : null}
        <Button
          size="multiline-touch"
          variant={canAdvance ? "default" : "secondary"}
          className="@max-[480px]/composer-surface:flex-1"
          disabled={responseDisabled || !canAdvance}
          onClick={onAdvance}
        >
          {isResponding ? (
            <T>Submitting…</T>
          ) : progress.isLastQuestion ? (
            <T context="verb, submits answers">Submit</T>
          ) : (
            <T context="button that goes to the next question">Next</T>
          )}
        </Button>
      </YourTurnActions>
    </YourTurnItem>
  );
});

// Drawn with ui/radio-group's look instead of using its Radio: Radio only checks inside a
// RadioGroup, whose arrow keys would change the answer while moving through the options.
function OptionRadio({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className="relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border border-muted-foreground sm:size-4"
    >
      {checked ? (
        <span className="-inset-px absolute flex items-center justify-center rounded-full bg-primary before:size-2 before:rounded-full before:bg-primary-foreground sm:before:size-1.5" />
      ) : null}
    </span>
  );
}

function isComposerEditorElement(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !isInSideChatPane(target) &&
    target.closest('[data-testid="composer-editor"]') !== null
  );
}

function subscribeToDocumentFocus(onChange: () => void) {
  document.addEventListener("focusin", onChange);
  document.addEventListener("focusout", onChange);
  return () => {
    document.removeEventListener("focusin", onChange);
    document.removeEventListener("focusout", onChange);
  };
}

function isAnswerBoxFocused(): boolean {
  return isComposerEditorElement(document.activeElement);
}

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
