import {
  EnvironmentId,
  NodeId,
  type OrchestrationV2PendingRuntimeRequestSummary,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2ThreadShell,
  RunId,
  RuntimeRequestId,
  type ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import { parseThreadKey, threadKey } from "./entities.ts";
import { type EnvironmentThreadShell, presentThreadShell } from "./models.ts";
import { v2ThreadShell } from "./orchestrationV2TestFixtures.ts";
import type { PendingThreadRequests } from "./threadRequests.ts";
import {
  createWaitingItemsAtom,
  createWaitingRowsAtom,
  resolveWaitingItems,
} from "./waitingItems.ts";

const home = EnvironmentId.make("home");
const away = EnvironmentId.make("away");
const NOW = "2026-06-20T12:00:00.000Z";
const at = (minute: number) =>
  DateTime.makeUnsafe(`2026-06-20T11:${String(minute).padStart(2, "0")}:00.000Z`);

const asks = (
  minute: number,
  fields: Partial<OrchestrationV2PendingRuntimeRequestSummary> = {},
): Partial<OrchestrationV2ThreadShell> => ({
  status: "waiting",
  latestRunId: RunId.make("run"),
  pendingRuntimeRequest: {
    id: RuntimeRequestId.make(`request-${minute}`),
    kind: "command",
    createdAt: at(minute),
    ...fields,
  },
});
const under = (parent: string, sideChat = false): Partial<OrchestrationV2ThreadShell> => ({
  lineage: {
    rootThreadId: ThreadId.make(parent),
    parentThreadId: ThreadId.make(parent),
    ...(sideChat
      ? { relationshipToParent: "fork", sideChat: true }
      : { relationshipToParent: "subagent" }),
  },
});
const thread = (
  id: string,
  fields: Partial<OrchestrationV2ThreadShell> = {},
  environmentId = home,
) =>
  presentThreadShell(environmentId, {
    ...v2ThreadShell,
    id: ThreadId.make(id),
    title: `Title of ${id}`,
    ...fields,
  });
const items = (
  threads: ReadonlyArray<EnvironmentThreadShell>,
  delegatedUnderParent: ReadonlyArray<string> = [],
) =>
  resolveWaitingItems(threads, { delegatedUnderParent: new Set(delegatedUnderParent), now: NOW });
const ids = (...input: Parameters<typeof items>) =>
  items(...input).map((item) => item.thread.threadId);
const planned: Partial<OrchestrationV2ThreadShell> = {
  interactionMode: "plan",
  hasActionableProposedPlan: true,
  status: "completed",
  latestRunId: RunId.make("run"),
  latestRunCompletedAt: at(20),
};

describe("waiting items", () => {
  it("lists what each thread asks, the longest waiting first", () => {
    const list = items([
      thread("question", asks(30, { kind: "user_input" })),
      thread("idle"),
      thread("approval", asks(10, { kind: "file-change" })),
      thread("plan", planned),
      thread("link", asks(40, { kind: "user_input", userOnly: true })),
      thread("sign-in", {
        pendingBackgroundTasks: [
          {
            kind: "command",
            taskId: "login",
            description: "Open the sign-in link",
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: DateTime.formatIso(at(5)),
          },
        ],
      }),
    ]);
    expect(list.map((item) => [item.thread.threadId, item.ask])).toEqual([
      ["sign-in", { kind: "action", description: "Open the sign-in link" }],
      ["approval", { kind: "approval", requestId: "request-10", requestKind: "file-change" }],
      ["plan", { kind: "plan" }],
      ["question", { kind: "question", requestId: "request-30" }],
      ["link", { kind: "action", description: null }],
    ]);
    expect(list[1]?.since).toBe(DateTime.formatIso(at(10)));
  });

  it("gives a subagent, a side chat and a task on another workstation their own item, and the parent none for them", () => {
    const delegated = thread(
      "delegated",
      {
        ...asks(3),
        delegatedFrom: {
          environmentId: home,
          threadId: ThreadId.make("parent"),
          taskId: null,
        } as never,
      },
      away,
    );
    const list = items(
      [
        {
          ...thread("parent", { status: "waiting", latestRunId: RunId.make("run") }),
          pendingSubagentRequest: "approval",
        },
        thread("subagent", { ...under("parent"), ...asks(1) }),
        thread("nested", { ...under("subagent"), ...asks(2) }),
        thread("side", { ...under("parent", true), ...asks(4, { kind: "user_input" }) }),
        delegated,
      ],
      [threadKey({ environmentId: away, threadId: delegated.id })],
    );
    expect(list.map((item) => [item.thread.threadId, item.parentTitle])).toEqual([
      ["subagent", "Title of parent"],
      ["nested", "Title of parent"],
      ["delegated", "Title of parent"],
      ["side", "Title of parent"],
    ]);
  });

  it("leaves a subagent's question to the agent that started it, unless only a person can answer", () => {
    const parent = thread("parent");
    const question = asks(1, { kind: "user_input" });
    expect(ids([parent, thread("child", { ...under("parent"), ...question })])).toEqual([]);
    expect(
      ids([
        parent,
        thread("child", { ...under("parent"), ...asks(1, { kind: "user_input", userOnly: true }) }),
      ]),
    ).toEqual(["child"]);
    // An ended subagent waits for nobody, and a provider's own subagent asks on its parent.
    expect(
      ids([parent, thread("child", { ...under("parent"), ...asks(1), status: "completed" })]),
    ).toEqual([]);
    expect(
      ids([
        parent,
        thread("child", { ...under("parent"), ...asks(1), creationSource: "provider" }),
      ]),
    ).toEqual([]);
  });

  it("lists a side chat's plan, and leaves a subagent's to the agent that started it", () => {
    expect(
      ids([
        thread("parent"),
        thread("side", { ...under("parent", true), ...planned }),
        thread("child", { ...under("parent"), ...planned }),
      ]),
    ).toEqual(["side"]);
  });

  it("leaves out settled and archived threads with their children, and what was snoozed", () => {
    const snoozed = {
      snoozedAt: at(30),
      snoozedUntil: DateTime.makeUnsafe("2026-06-21T00:00:00.000Z"),
    };
    expect(
      ids([
        thread("archived", { ...asks(1), archivedAt: at(2) }),
        thread("settled", { ...asks(1), settledOverride: "settled" }),
        thread("child", { ...under("archived"), ...asks(1) }),
        thread("asked-before", { ...asks(10, { kind: "user_input" }), ...snoozed }),
        thread("asked-since", { ...asks(40, { kind: "user_input" }), ...snoozed }),
        thread("approval", { ...asks(50), ...snoozed }),
        thread("plan", { ...planned, ...snoozed }),
      ]),
    ).toEqual(["asked-since", "approval"]);
  });

  it("keeps its list while nothing that waits changes", () => {
    const registry = AtomRegistry.make();
    const threadShellsAtom = Atom.make([thread("approval", asks(1)), thread("other")]);
    const atom = createWaitingItemsAtom({
      threadShellsAtom,
      delegatedUnderParentAtom: Atom.make<ReadonlySet<string>>(new Set<string>()),
    });
    registry.mount(atom);
    const before = registry.get(atom);
    registry.set(threadShellsAtom, [
      thread("approval", { ...asks(1), itemCount: 9 }),
      thread("other", { itemCount: 4 }),
    ]);
    expect(registry.get(atom)).toBe(before);
  });

  it("lists a snoozed request the moment it wakes", () => {
    vi.useFakeTimers({ now: Date.parse(NOW) });
    try {
      const registry = AtomRegistry.make();
      const atom = createWaitingItemsAtom({
        threadShellsAtom: Atom.make([
          thread("snoozed", {
            ...asks(1, { kind: "user_input" }),
            snoozedAt: at(30),
            snoozedUntil: DateTime.makeUnsafe("2026-06-20T12:01:00.000Z"),
          }),
        ]),
        delegatedUnderParentAtom: Atom.make<ReadonlySet<string>>(new Set<string>()),
      });
      registry.mount(atom);
      expect(registry.get(atom)).toEqual([]);
      vi.advanceTimersByTime(60_000);
      expect(registry.get(atom).map((item) => item.title)).toEqual(["Title of snoozed"]);
      registry.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

function makeWindow(shells: ReadonlyArray<EnvironmentThreadShell>) {
  const registry = AtomRegistry.make();
  const threadShellsAtom = Atom.make(shells);
  const requestsAtom = Atom.family((_key: string) =>
    Atom.make<ReadonlyArray<OrchestrationV2RuntimeRequest> | null>(null),
  );
  const read = new Set<string>();
  const key = (id: string) => threadKey({ environmentId: home, threadId: ThreadId.make(id) });
  const pendingRequestsAtom = Atom.family((ref: string) =>
    Atom.make((get): PendingThreadRequests | null => {
      read.add(ref);
      get.addFinalizer(() => read.delete(ref));
      const pending = get(requestsAtom(ref))?.filter((request) => request.status === "pending");
      if (pending === undefined) return null;
      return {
        approvals: pending
          .filter((request) => request.kind !== "user_input")
          .map((request) => ({
            requestId: request.id,
            requestKind: "command",
            createdAt: DateTime.formatIso(request.createdAt),
            detail: `run ${request.id}`,
            responseCapability: "live",
          })),
        userInputs: pending
          .filter((request) => request.kind === "user_input")
          .map((request) => ({
            requestId: request.id,
            createdAt: DateTime.formatIso(request.createdAt),
            questions: [
              {
                id: "keep",
                header: "Keep",
                question: "Keep how long?",
                options: [{ label: "A month", value: "30" }, { label: "Forever" }],
                multiSelect: false,
              },
            ],
            responseCapability: "live",
            dismissible: false,
          })) as never,
      };
    }).pipe(Atom.setIdleTTL(0)),
  );
  const waitingItemsAtom = createWaitingItemsAtom({
    threadShellsAtom,
    delegatedUnderParentAtom: Atom.make<ReadonlySet<string>>(new Set<string>()),
  });
  const rowsAtom = createWaitingRowsAtom({
    waitingItemsAtom,
    pendingRequestsAtom: (ref: ScopedThreadRef) => pendingRequestsAtom(threadKey(ref)),
    runtimeRequestsAtom: (ref: ScopedThreadRef) =>
      Atom.map(requestsAtom(threadKey(ref)), (requests) => requests ?? []),
  });
  registry.mount(rowsAtom);
  return {
    registry,
    rowsAtom,
    waitingItemsAtom,
    /** The threads whose details are read now. */
    subscribed: () => [...read].map((ref) => parseThreadKey(ref).threadId),
    list: (next: ReadonlyArray<EnvironmentThreadShell>) => registry.set(threadShellsAtom, next),
    details: (id: string, requests: ReadonlyArray<OrchestrationV2RuntimeRequest>) =>
      registry.set(requestsAtom(key(id)), requests),
    rows: () =>
      registry
        .get(rowsAtom)
        .map((row) => [
          row.item.thread.threadId,
          (row.approval ?? row.question)?.requestId ?? null,
          row.outcome,
        ]),
  };
}

const request = (
  minute: number,
  fields: Partial<OrchestrationV2RuntimeRequest> = {},
): OrchestrationV2RuntimeRequest => ({
  id: RuntimeRequestId.make(`request-${minute}`),
  nodeId: NodeId.make("node"),
  providerTurnId: null,
  nativeRequestRef: null,
  kind: "command",
  status: "pending",
  responseCapability: { type: "message" },
  createdAt: at(minute),
  resolvedAt: null,
  ...fields,
});

describe("waiting rows", () => {
  it("keeps a settled row in place with what was decided, wherever it was decided", async () => {
    const one = thread("one", asks(1));
    const two = thread("two", asks(2, { kind: "user_input" }));
    const three = thread("three", asks(3));
    const window = makeWindow([one, two, three]);
    expect(window.rows()).toEqual([
      ["one", null, null],
      ["two", null, null],
      ["three", null, null],
    ]);
    window.details("one", [request(1)]);
    window.details("two", [request(2, { kind: "user_input" })]);
    window.details("three", [request(3)]);
    const keys = window.registry.get(window.rowsAtom).map((row) => row.key);
    window.details("one", [request(1, { status: "resolved", decision: "acceptForSession" })]);
    // The list still names the answered request here.
    expect(window.rows()).toHaveLength(3);
    window.list([two, three]);
    window.details("two", [
      request(2, { kind: "user_input", status: "resolved", answers: { keep: "30" } }),
    ]);
    window.list([three]);
    window.details("three", [request(3, { status: "cancelled" })]);
    window.list([]);
    expect(window.rows()).toEqual([
      ["one", "request-1", { kind: "approved" }],
      ["two", "request-2", { kind: "answered", answer: "A month" }],
      ["three", "request-3", { kind: "gone" }],
    ]);
    expect(window.registry.get(window.rowsAtom).map((row) => row.key)).toEqual(keys);
    expect(window.registry.get(window.waitingItemsAtom)).toEqual([]);
    await vi.waitFor(() => expect(window.subscribed()).toEqual([]));
  });

  it("adds what comes later at the end, though it waited longer", () => {
    const window = makeWindow([thread("two", asks(2))]);
    window.details("two", [request(2)]);
    window.list([thread("one", asks(1)), thread("two", asks(2))]);
    expect(window.rows().map(([id]) => id)).toEqual(["two", "one"]);
  });

  it("shows two requests of one thread one after the other, the older first", () => {
    const window = makeWindow([thread("one", asks(1)), thread("other", asks(5))]);
    window.details("one", [request(1)]);
    // The list names the newest request; the older one is already on screen.
    window.list([thread("one", asks(2)), thread("other", asks(5))]);
    window.details("one", [request(1), request(2)]);
    expect(window.rows()).toEqual([
      ["one", "request-1", null],
      ["other", null, null],
    ]);
    window.details("one", [request(1, { status: "resolved", decision: "decline" }), request(2)]);
    expect(window.rows()).toEqual([
      ["one", "request-1", { kind: "declined" }],
      ["other", null, null],
      ["one", "request-2", null],
    ]);
  });

  it("starts over when something waits again after everything was settled", () => {
    const window = makeWindow([thread("one", asks(1))]);
    window.details("one", [request(1)]);
    window.details("one", [request(1, { status: "resolved", decision: "accept" })]);
    window.list([]);
    expect(window.rows()).toHaveLength(1);
    window.list([thread("one", asks(9))]);
    window.details("one", [request(9)]);
    expect(window.rows()).toEqual([["one", "request-9", null]]);
  });

  it("keeps in step with the list when a thread is put away while its request waits", async () => {
    const one = thread("one", asks(1));
    const two = thread("two", asks(2));
    const window = makeWindow([one, two]);
    window.details("one", [request(1)]);
    window.details("two", [request(2)]);
    window.list([two]);
    expect(window.rows()).toEqual([
      ["one", "request-1", { kind: "away" }],
      ["two", "request-2", null],
    ]);
    // Brought back, it waits again below what is on screen.
    window.list([one, two]);
    expect(window.rows()).toEqual([
      ["one", "request-1", { kind: "gone" }],
      ["two", "request-2", null],
      ["one", "request-1", null],
    ]);
    // The list can hear of an answer before the thread does.
    window.list([one]);
    window.details("two", [request(2, { status: "resolved", decision: "accept" })]);
    expect(window.rows()[1]).toEqual(["two", "request-2", { kind: "approved" }]);
    window.details("one", [request(1, { status: "cancelled" })]);
    window.list([]);
    await vi.waitFor(() => expect(window.subscribed()).toEqual([]));
  });

  it("closes a plan's row once the thread moves on", () => {
    const window = makeWindow([thread("plan", planned)]);
    expect(window.rows()).toEqual([["plan", null, null]]);
    window.list([thread("plan", { ...planned, hasActionableProposedPlan: false })]);
    expect(window.rows()).toEqual([["plan", null, { kind: "gone" }]]);
  });
});
