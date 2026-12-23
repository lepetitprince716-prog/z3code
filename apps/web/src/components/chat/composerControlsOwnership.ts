/**
 * Where the permissions chip shows, whether the mode block overflows, and which control answers
 * the composer.mode shortcut. A new thread names its permissions in the strip under the composer.
 * Any other thread has them in the model picker's footer, and the chip shows only while the mode
 * differs from the default. The rule: composer.mode has one target.
 */
export function resolveComposerControlsOwnership(input: {
  readonly matchesDefault: boolean;
  readonly shownInStrip: boolean;
  readonly collapsed: boolean;
  /** How many trailing blocks the width measurement moved into the overflow menu. */
  readonly measuredHiddenBlockCount: number;
}) {
  const accessDisplay =
    input.matchesDefault || input.shownInStrip
      ? ("hidden" as const)
      : input.collapsed
        ? ("icon" as const)
        : ("label" as const);
  const showModeBlock = accessDisplay !== "hidden";
  const modeHidden = showModeBlock && input.measuredHiddenBlockCount > 0;
  const hiddenBlockIds = modeHidden ? (["mode"] as const) : ([] as const);
  const overflowShowsPermissions = modeHidden;
  return {
    accessDisplay,
    showModeBlock,
    hiddenBlockCount: hiddenBlockIds.length,
    hiddenBlockIds,
    overflowShowsPermissions,
    /** Without a visible chip or an overflow menu holding it, the model picker answers composer.mode. */
    pickerOwnsModeShortcut:
      !input.shownInStrip && !overflowShowsPermissions && accessDisplay === "hidden",
  };
}
