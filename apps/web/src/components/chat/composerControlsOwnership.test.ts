import { describe, expect, it } from "vite-plus/test";

import { resolveComposerControlsOwnership } from "./composerControlsOwnership";

const base = {
  matchesDefault: true,
  shownInStrip: false,
  collapsed: false,
  measuredHiddenBlockCount: 0,
};

describe("resolveComposerControlsOwnership", () => {
  it("shows a labelled chip that owns composer.mode when the mode differs", () => {
    const result = resolveComposerControlsOwnership({ ...base, matchesDefault: false });
    expect(result).toMatchObject({
      accessDisplay: "label",
      showModeBlock: true,
      pickerOwnsModeShortcut: false,
    });
  });

  it("leaves composer.mode to the new-thread strip while it names the permissions", () => {
    expect(resolveComposerControlsOwnership({ ...base })).toMatchObject({
      accessDisplay: "hidden",
      pickerOwnsModeShortcut: true,
    });
    expect(
      resolveComposerControlsOwnership({ ...base, matchesDefault: false, shownInStrip: true }),
    ).toMatchObject({ accessDisplay: "hidden", pickerOwnsModeShortcut: false });
  });
});
