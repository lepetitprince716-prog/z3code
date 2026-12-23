import { questionText } from "@t3tools/client-runtime/contract-labels";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import type { Ref } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import type { PendingUserInput } from "../../session-logic";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { CheckboxMark } from "../ui/checkbox";
import { Kbd } from "../ui/kbd";

/** The answers a question offers. A press or a digit chooses; Enter on the chosen one sends it. */
export function PendingQuestionOptions({
  ref,
  question,
  cwd,
  threadRef,
  selected,
  disabled,
  canAdvance,
  optionsOnly,
  textAlign = "text-start",
  shortcutBadgePrefix = "",
  keysApply = true,
  onToggleOption,
  onAdvance,
}: {
  ref?: Ref<HTMLDivElement>;
  question: PendingUserInput["questions"][number];
  cwd: string | undefined;
  threadRef: ScopedThreadRef;
  /** For each option, whether it is chosen. */
  selected: ReadonlyArray<boolean>;
  disabled: boolean;
  canAdvance: boolean;
  /** The question takes no typed answer, so the chosen option, or the first, holds the focus. */
  optionsOnly: boolean;
  textAlign?: "text-start" | "text-left" | "text-right";
  shortcutBadgePrefix?: string;
  /** False when this connection cannot answer, so the options do not name their keys. */
  keysApply?: boolean;
  onToggleOption: (questionId: string, optionValue: string) => void;
  onAdvance: () => void;
}) {
  const shown = questionText(question.question, useMessages());
  const focusIndex = Math.max(0, selected.indexOf(true));
  return (
    <div ref={ref} className="flex flex-col px-2 pt-1.5 wrap-anywhere">
      {question.options.map((option, index) => {
        const optionValue = option.value ?? option.label;
        const isSelected = selected[index] === true;
        // The h-5 slots match the label's line box, so the indicator and shortcut stay on its first line.
        return (
          // The preview sits outside the button: it can hold links.
          <div key={`${question.id}:${optionValue}`}>
            <button
              type="button"
              aria-pressed={isSelected}
              disabled={disabled}
              data-question-option
              data-workspace-focus-default={optionsOnly && index === focusIndex ? "" : undefined}
              onClick={() => onToggleOption(question.id, optionValue)}
              onKeyDown={(event) => {
                // Space still clears the option; Enter on a chosen one sends it.
                if (event.key !== "Enter" || !isSelected || !canAdvance) return;
                event.preventDefault();
                if (!event.repeat) onAdvance();
              }}
              className={cn(
                textAlign,
                "flex min-h-11 w-full cursor-pointer items-start gap-2.5 rounded-md px-2 py-3 text-foreground focus-ring transition-colors duration-120 hover:bg-accent disabled:cursor-default disabled:text-muted-foreground disabled:hover:bg-transparent sm:min-h-8 sm:py-1.5 pointer-coarse:min-h-10 pointer-coarse:py-2.5",
                isSelected && "bg-accent",
              )}
            >
              <span className="flex h-5 shrink-0 items-center">
                {question.multiSelect ? (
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
              {index < 9 && keysApply ? (
                <span
                  data-key-hint
                  className="flex h-5 shrink-0 items-center pointer-coarse:hidden"
                >
                  <Kbd variant="outline">{`${shortcutBadgePrefix}${index + 1}`}</Kbd>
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
  );
}

export function PendingQuestionActions({
  onDismiss,
  onPrevious,
  onAdvance,
  canAdvance,
  answered = true,
  isLastQuestion,
  isResponding,
  disabled,
}: {
  /** Null for a question that must be answered. */
  onDismiss: (() => void) | null;
  /** Null on the first question. */
  onPrevious: (() => void) | null;
  onAdvance: () => void;
  canAdvance: boolean;
  /** False while going on would leave the question without an answer. */
  answered?: boolean;
  isLastQuestion: boolean;
  isResponding: boolean;
  disabled: boolean;
}) {
  const gt = useGT();
  return (
    <>
      {onDismiss ? (
        <Button
          size="multiline-touch"
          variant="ghost-muted"
          className="@max-[480px]/composer-surface:flex-1"
          aria-label={gt`Dismiss question without answering`}
          disabled={isResponding}
          data-pending-user-input-dismiss
          onClick={onDismiss}
        >
          <T context="verb, closes a question without answering it">Dismiss</T>
        </Button>
      ) : null}
      {onPrevious ? (
        <Button
          size="multiline-touch"
          variant="outline"
          className="@max-[480px]/composer-surface:flex-1"
          disabled={disabled}
          onClick={onPrevious}
        >
          <T context="button that goes to the previous question">Previous</T>
        </Button>
      ) : null}
      <Button
        size="multiline-touch"
        variant={canAdvance && answered ? "default" : "secondary"}
        className="@max-[480px]/composer-surface:flex-1"
        disabled={disabled || !canAdvance}
        onClick={onAdvance}
      >
        {isResponding ? (
          <T>Submitting…</T>
        ) : isLastQuestion ? (
          <T context="verb, submits answers">Submit</T>
        ) : (
          <T context="button that goes to the next question">Next</T>
        )}
      </Button>
    </>
  );
}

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
