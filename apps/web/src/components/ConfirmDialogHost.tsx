import { msg, T, useMessages } from "gt-react";
import { type FocusEvent, useRef, useSyncExternalStore } from "react";

import {
  completeConfirmDialogClose,
  readConfirmDialogState,
  respondToConfirmDialog,
  subscribeConfirmDialogHost,
} from "../confirmDialog";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogAction,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";
import type { MessageResolver } from "../i18n/messages";

type ConfirmationCopy = {
  readonly title: string;
  readonly description: string | null;
};

// LocalApi.confirm takes one string; translated questions may end in a full-width mark.
const QUESTION_MARK = /[?？]/;

function resolveConfirmDialogCopy(message: string, resolve: MessageResolver): ConfirmationCopy {
  const normalizedMessage = message.trim();
  const lines = normalizedMessage.split("\n");
  const questionLineIndex = lines.findIndex((line) => QUESTION_MARK.test(line.trim().slice(-1)));

  if (questionLineIndex >= 0) {
    const title = lines[questionLineIndex]!.trim();
    const description = lines
      .filter((_, index) => index !== questionLineIndex)
      .join("\n")
      .trim();
    return { title, description: description || null };
  }

  const questionMarkIndex = normalizedMessage.search(QUESTION_MARK);
  if (questionMarkIndex >= 0) {
    return {
      title: normalizedMessage.slice(0, questionMarkIndex + 1).trim(),
      description: normalizedMessage.slice(questionMarkIndex + 1).trim() || null,
    };
  }

  return {
    title: resolve(msg("Confirm action")),
    description: normalizedMessage || resolve(msg("This action requires your confirmation.")),
  };
}

/**
 * What was confirmed often removes the control that asked for it, and its row, while the dialog is
 * still closing. Focus then goes to the control that is now where the lost one was.
 */
function useFocusPastRemoval() {
  const origin = useRef<{
    readonly control: HTMLElement;
    readonly top: number;
    /** The control's containers, from its list outwards. */
    readonly around: ReadonlyArray<HTMLElement>;
  } | null>(null);
  const onFocus = ({ currentTarget, relatedTarget: control }: FocusEvent<HTMLElement>) => {
    if (!(control instanceof HTMLElement) || currentTarget.contains(control)) return;
    const around = ["[data-slot=settings-group], [role=list]", "[data-workspace-area]"].flatMap(
      (selector) => control.closest<HTMLElement>(selector) ?? [],
    );
    origin.current = { control, top: control.getBoundingClientRect().top, around };
  };
  const finalFocus = () => {
    const active = document.activeElement;
    const { control, top, around } = origin.current ?? {};
    origin.current = null;
    if (active !== null && active !== document.body && !active.closest("[data-confirm-dialog]"))
      return false;
    if (control === undefined || control.isConnected || top === undefined) return true;
    for (const container of around ?? []) {
      const distance = (element: HTMLElement) =>
        Math.abs(element.getBoundingClientRect().top - top);
      const [nearest] = [
        ...container.querySelectorAll<HTMLElement>("button:enabled, a[href], input:enabled"),
      ]
        .filter((element) => element.checkVisibility() && element.tabIndex >= 0)
        .sort((left, right) => distance(left) - distance(right));
      if (nearest) return nearest;
    }
    return true;
  };
  return { onFocus, finalFocus };
}

export function ConfirmDialogHost() {
  const m = useMessages();
  const state = useSyncExternalStore(
    subscribeConfirmDialogHost,
    readConfirmDialogState,
    readConfirmDialogState,
  );

  const copy = resolveConfirmDialogCopy(state.status === "idle" ? "" : state.message, m);
  const confirmVariant = state.status === "idle" ? "default" : state.variant;
  const focusConfirm = state.status !== "idle" && state.initialFocus === "confirm";
  const confirmLabel = (state.status !== "idle" && state.confirmLabel) || <T>Confirm</T>;
  const focusPastRemoval = useFocusPastRemoval();
  const onCancel = () => respondToConfirmDialog(false);
  const onConfirm = () => respondToConfirmDialog(true);

  return (
    <AlertDialog
      open={state.status === "confirming"}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) completeConfirmDialogClose();
      }}
    >
      <AlertDialogPopup data-confirm-dialog {...focusPastRemoval}>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          {copy.description ? (
            <AlertDialogDescription className="whitespace-pre-line">
              {copy.description}
            </AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </AlertDialogClose>
          {focusConfirm && confirmVariant === "default" ? (
            <AlertDialogAction onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
          ) : (
            <Button variant={confirmVariant} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
