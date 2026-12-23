import { assert, describe, it } from "vite-plus/test";

import { getProjectFilePickerMatches } from "./ProjectFilePicker.logic";

function pathsForQuery(entries: Parameters<typeof getProjectFilePickerMatches>[0], query: string) {
  return getProjectFilePickerMatches(entries, query).map(({ name, path }) => ({ name, path }));
}

describe("getProjectFilePickerMatches", () => {
  it("matches ordered characters while allowing skipped characters", () => {
    const fuzzyEntries = [
      { kind: "file", path: "src/TestFlags.tsx" },
      { kind: "file", path: "src/SubtestFlow.tsx" },
      { kind: "file", path: "src/useSubtestFlags.ts" },
      {
        kind: "file",
        path: "src/useSubtestFlags/useTabActivity.ts",
      },
    ] as const;

    assert.deepEqual(
      pathsForQuery(fuzzyEntries, "testf").map(({ name }) => name),
      ["TestFlags.tsx", "SubtestFlow.tsx", "useSubtestFlags.ts", "useTabActivity.ts"],
    );
    assert.deepEqual(getProjectFilePickerMatches(fuzzyEntries, "tsfl")[0], {
      name: "TestFlags.tsx",
      nameMatchIndices: [0, 2, 4, 5],
      path: "src/TestFlags.tsx",
      folder: "src",
      folderMatchIndices: [],
    });
  });

  it("marks the folder only for what the name does not match", () => {
    const marks = (path: string, query: string) => {
      const [match] = getProjectFilePickerMatches([{ kind: "file", path }], query);
      return { name: match?.nameMatchIndices, folder: match?.folderMatchIndices };
    };
    assert.deepEqual(marks("server/export.ts", "ex"), { name: [0, 1], folder: [] });
    assert.deepEqual(marks("server/order/index.ts", "ord"), { name: [], folder: [7, 8, 9] });
    assert.deepEqual(marks("server/export.ts", "server/ex"), {
      name: [0, 1],
      folder: [0, 1, 2, 3, 4, 5],
    });
  });
});
