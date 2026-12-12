import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { type ClosedViewEntry, useClosedViewStore } from "./closedViewStore";

const refA = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make("thread-A"));
const files = (threadRef: typeof refA) =>
  ({
    kind: "panel-tab",
    threadRef,
    surface: {
      kind: "file",
      id: "file:notes.md",
      relativePath: "notes.md",
      revealLine: null,
      revealRequestId: 1,
    },
  }) as const;

beforeEach(() => {
  useClosedViewStore.setState({ entries: [] });
});

describe("closedViewStore", () => {
  it("drops removed tabs and malformed entries from saved history", async () => {
    const store = useClosedViewStore.getState();
    const sideChatId = store.remember({
      kind: "panel-tab",
      threadRef: refA,
      // Saved before a side chat's tab became a `thread` surface.
      surface: { id: "side-chat:side", kind: "side-chat", threadId: "side" } as never,
    });
    const publicId = store.remember(files(refA));
    const { storage, name } = useClosedViewStore.persist.getOptions();
    await storage!.setItem(name!, {
      state: {
        entries: [
          null,
          {},
          { kind: "browser" },
          { kind: "browser", snapshot: null },
          {
            id: "browser-entry",
            kind: "browser",
            threadRef: refA,
            snapshot: { threadId: refA.threadId, tabId: "tab", navStatus: { _tag: "Idle" } },
          },
          {
            id: "browser-surface",
            kind: "panel-tab",
            threadRef: refA,
            surface: { id: "browser:new", kind: "preview", resourceId: null },
          },
          {
            id: "device-surface",
            kind: "panel-tab",
            threadRef: refA,
            surface: { id: "device", kind: "device" },
          },
          {
            id: "closed-issue",
            kind: "panel-tab",
            threadRef: refA,
            surface: { id: "issue:project-1:linear:team:T-1", kind: "issue" },
          },
          {
            id: "closed-workflow-run",
            kind: "panel-tab",
            threadRef: refA,
            surface: { id: "workflow-run:env-1:run-1", kind: "workflow-run" },
          },
          {
            id: "closed-pull-request",
            kind: "panel-tab",
            threadRef: refA,
            surface: { id: "pull-request:env-1:project-1:github.com:a/b#1", kind: "pull-request" },
          },
          {
            id: "closed-pull-requests",
            kind: "panel-tab",
            threadRef: refA,
            surface: { id: "pull-requests", kind: "pull-requests" },
          },
          {
            id: "closed-diff",
            kind: "panel-tab",
            threadRef: refA,
            surface: { id: "diff", kind: "diff" },
          },
          ...useClosedViewStore.getState().entries,
        ] as ClosedViewEntry[],
      },
      version: 5,
    });
    await useClosedViewStore.persist.rehydrate();
    expect(useClosedViewStore.persist.hasHydrated()).toBe(true);
    expect(useClosedViewStore.getState().entries.map((entry) => entry.id)).toEqual([
      publicId,
      sideChatId,
    ]);
    expect(useClosedViewStore.getState().entries.at(-1)).toMatchObject({
      surface: { id: "thread:side", kind: "thread", threadId: "side" },
    });
  });
});
