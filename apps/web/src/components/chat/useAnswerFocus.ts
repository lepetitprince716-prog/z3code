import { type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";

const canHoldFocus = (element: HTMLElement) =>
  element.checkVisibility({ visibilityProperty: true }) &&
  !element.matches(":disabled") &&
  element.closest("[inert]") === null;

const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

/**
 * Keeps the keyboard with the chat being answered: on an option while its question takes nothing
 * else, in its message box otherwise.
 */
export function useAnswerFocus(
  formRef: RefObject<HTMLElement | null>,
  focusMessageBox: () => void,
  { optionsOnly, canAnswer }: { readonly optionsOnly: boolean; readonly canAnswer: boolean },
) {
  const focusAnswer = useEffectEvent((form: HTMLElement) => {
    const answer = canAnswer ? "[data-workspace-focus-default]" : "button:not(:disabled)";
    if (optionsOnly) form.querySelector<HTMLElement>(answer)?.focus({ preventScroll: true });
    else focusMessageBox();
  });

  const couldAnswer = useRef(canAnswer);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves DOM focus off the button that stood in for the disabled options
  useLayoutEffect(() => {
    const form = formRef.current;
    const waited = !couldAnswer.current && canAnswer;
    couldAnswer.current = canAnswer;
    if (form && waited && optionsOnly && !isTouch() && form.contains(document.activeElement))
      focusAnswer(form);
  }, [formRef, optionsOnly, canAnswer]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for DOM focus that a side chat's composer loses
  useEffect(() => {
    const form = formRef.current;
    // The page looks for the first message box, which is the main chat's.
    if (!form?.closest("[data-side-chat-pane]")) return;
    const recover = (event: FocusEvent) => {
      const lost = event.target;
      if (!(lost instanceof HTMLElement) || event.relatedTarget || isTouch()) return;
      // A button that was disabled for its own answer may be back for a moment before it leaves.
      const gaveWay = !canHoldFocus(lost);
      const settle = () => {
        const { activeElement, body } = document;
        if (
          document.hasFocus() &&
          form.isConnected &&
          (activeElement === body || activeElement?.contains(form)) &&
          (gaveWay || !canHoldFocus(lost))
        )
          focusAnswer(form);
      };
      requestAnimationFrame(() => {
        settle();
        // A narrow window shows the side chat in a sheet, which takes what its content loses.
        requestAnimationFrame(settle);
      });
    };
    form.addEventListener("focusout", recover);
    return () => form.removeEventListener("focusout", recover);
  }, [formRef]);
}
