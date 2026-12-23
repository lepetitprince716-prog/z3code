import type { KeyboardEvent } from "react";

/**
 * Esc in a field with changes gives the old value back. An unhandled Esc closes the page or dialog
 * around it, and the blur that follows would save what was typed so far.
 */
export function restoreOnEscape(
  event: KeyboardEvent<HTMLElement>,
  changed: boolean,
  restore: () => void,
) {
  if (event.key !== "Escape") return;
  if (event.nativeEvent.isComposing || event.keyCode === 229) {
    // Base UI's Escape dismiss skips isComposing, not a bare keyCode 229 from an IME.
    event.stopPropagation();
    return;
  }
  if (!changed) return;
  event.preventDefault();
  event.stopPropagation();
  restore();
}
