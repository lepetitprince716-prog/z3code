import { RegistryContext } from "@effect/atom-react";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import type { WaitingItem } from "@t3tools/client-runtime/state/waiting-items";
import {
  EnvironmentId,
  type OrchestrationV2RuntimeRequest,
  ProjectId,
  RuntimeRequestId,
  type ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { AsyncResult, Atom } from "effect/reactivity";
import { Profiler } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { act, fakeTimers, render } from "../../../test/render";
import { appAtomRegistry } from "../../rpc/atomRegistry";

const state = vi.hoisted(() => ({
  respond: vi.fn(),
  open: vi.fn(),
  phase: "connected",
  denied: false,
  sidebarRenders: 0,
  pageRenders: 0,
  skippedMs: 0,
  answeredBehind: vi.fn(),
}));
const environmentId = EnvironmentId.make("home");
interface Details {
  readonly pending: PendingThreadRequests;
  readonly requests: ReadonlyArray<OrchestrationV2RuntimeRequest>;
}
const { itemsAtom, detailsAtom } = await vi.hoisted(async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    itemsAtom: Atom.make<ReadonlyArray<WaitingItem>>([]).pipe(Atom.keepAlive),
    detailsAtom: Atom.family((_key: string) =>
      Atom.make<Details | null>(null).pipe(Atom.keepAlive),
    ),
  };
});

vi.mock(import("../../state/threads"), async (original) => {
  const { createWaitingRowsAtom } = await import("@t3tools/client-runtime/state/waiting-items");
  const pendingRequestsAtom = Atom.family((key: string) =>
    Atom.map(detailsAtom(key), (details) => details?.pending ?? null),
  );
  const runtimeRequestsAtom = Atom.family((key: string) =>
    Atom.map(detailsAtom(key), (details) => details?.requests ?? []),
  );
  return {
    ...(await original()),
    waitingItemsAtom: itemsAtom,
    openWaitingRows: () =>
      createWaitingRowsAtom({
        waitingItemsAtom: itemsAtom,
        pendingRequestsAtom: (ref) => pendingRequestsAtom(threadKey(ref)),
        runtimeRequestsAtom: (ref) => runtimeRequestsAtom(threadKey(ref)),
      }),
  };
});
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => !state.denied,
  useEnvironmentScopeDenied: () => state.denied,
  readEnvironmentScope: () => !state.denied,
  readEnvironmentScopeDenied: () => state.denied,
}));
vi.mock(import("../../state/presentation"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentPresentations: {
      ...actual.environmentPresentations,
      connectionPhaseAtom: () => Atom.make(state.phase) as never,
    },
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: () => state.respond as never,
}));
vi.mock(import("../sidebar/waitingThreads"), async (original) => ({
  ...(await original()),
  openWaitingThread: (_router, ref) => state.open(ref.threadId),
}));
vi.mock(import("../../state/server"), async (original) => {
  const { DEFAULT_RESOLVED_KEYBINDINGS } = await import("@t3tools/shared/keybindings");
  return {
    ...(await original()),
    primaryServerKeybindingsAtom: Atom.make(DEFAULT_RESOLVED_KEYBINDINGS),
  };
});
// The thread list needs live environments; only the count in its corner matters here.
vi.mock(import("../Sidebar"), async () => {
  const { WaitingCount } = await import("../sidebar/WaitingCount");
  return {
    default: function Sidebar() {
      state.sidebarRenders += 1;
      return <WaitingCount />;
    } as never,
  };
});

import { AppSidebarLayout } from "../AppSidebarLayout";
import { APPROVAL_KEY_GUARD_MS } from "../chat/approvalRequest";
import { useChatShortcuts } from "../chat/useChatShortcuts";
import { closeInbox, loadInbox, useInboxStore } from "./inboxStore";

type Kind = "approval" | "question" | "questions" | "plan";

/** The open thread has a request of its own, which answers to the same keys. */
function ThreadBehind() {
  useChatShortcuts({
    enabled: true,
    keybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    scriptKeybindings: [],
    getShortcutContext: () => ({
      approvalPending: true,
      composerEmpty: true,
      composerFocus: false,
      editableFocus: false,
      terminalFocus: false,
      terminalOpen: false,
      previewFocus: false,
      isWeb: true,
      modelPickerOpen: false,
    }),
    threadFindActive: false,
    composerRef: { current: null },
    branchToolbarRef: { current: null },
    closeThreadFind: () => {},
    commands: {
      "approval.accept": () => state.answeredBehind(),
      "approval.decline": () => state.answeredBehind(),
    },
    fallback: () => undefined,
  });
  return <textarea aria-label="Message" className="w-full" />;
}

const ref = (id: string): ScopedThreadRef => ({ environmentId, threadId: ThreadId.make(id) });
const createdAt = (minute: number) => `2026-06-20T11:${String(minute).padStart(2, "0")}:00.000Z`;

function item(id: string, minute: number, kind: Kind): WaitingItem {
  const requestId = RuntimeRequestId.make(`${id}-request`);
  return {
    thread: ref(id),
    projectId: ProjectId.make("shop"),
    title: `Thread ${id}`,
    ask:
      kind === "plan"
        ? { kind }
        : kind === "question" || kind === "questions"
          ? { kind: "question", requestId }
          : { kind, requestId, requestKind: "command" },
    since: createdAt(minute),
    worktreePath: null,
    parentTitle: null,
  };
}

/** What waits, and how the workstation settles it, as the client would hear of it. */
function workstation(...kinds: ReadonlyArray<readonly [string, Kind]>) {
  const items = kinds.map(([id, kind], index) => item(id, index, kind));
  const load = (id: string) => {
    const kind = kinds.find(([entry]) => entry === id)![1];
    const waiting = items.find((entry) => entry.thread.threadId === id)!;
    const requestId = RuntimeRequestId.make(`${id}-request`);
    const base = { requestId, createdAt: waiting.since, responseCapability: "live" as const };
    appAtomRegistry.set(detailsAtom(threadKey(waiting.thread)), {
      requests: [],
      pending:
        waiting.ask.kind === "approval"
          ? {
              approvals: [{ ...base, requestKind: "command", detail: `run ${id}` }],
              userInputs: [],
            }
          : {
              approvals: [],
              userInputs: [
                {
                  ...base,
                  dismissible: false,
                  questions: ["keep", ...(kind === "questions" ? ["then"] : [])].map(
                    (questionId) => ({
                      id: questionId,
                      header: questionId,
                      question:
                        questionId === "keep" ? "Keep builds how long?" : "What happens then?",
                      // Long enough that the key beside an option decides where it wraps.
                      options: ["A week", "A month", "Forever"].map((label) => ({
                        label,
                        description:
                          kind === "questions" ? `${label} ${"of builds ".repeat(6)}` : label,
                      })),
                      multiSelect: false,
                      allowCustomAnswer: false,
                    }),
                  ),
                },
              ],
            },
    });
  };
  const settle = (id: string, fields: Partial<OrchestrationV2RuntimeRequest>) => {
    const requestId = RuntimeRequestId.make(`${id}-request`);
    appAtomRegistry.set(detailsAtom(threadKey(ref(id))), {
      pending: { approvals: [], userInputs: [] },
      requests: [{ id: requestId, status: "resolved", ...fields } as OrchestrationV2RuntimeRequest],
    });
    appAtomRegistry.update(itemsAtom, (current) =>
      current.filter((entry) => entry.thread.threadId !== id),
    );
  };
  const stack = new DisposableStack();
  const now = performance.now.bind(performance);
  stack.use(vi.spyOn(performance, "now").mockImplementation(() => now() + state.skippedMs));
  stack.use(vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64"));
  stack.defer(() => {
    closeInbox();
    appAtomRegistry.set(itemsAtom, []);
    state.respond.mockReset();
    state.open.mockReset();
    state.answeredBehind.mockReset();
    state.phase = "connected";
    state.denied = false;
  });
  appAtomRegistry.set(itemsAtom, items);
  for (const [id, kind] of kinds) if (kind !== "plan") load(id);
  state.respond.mockImplementation(async ({ input }) => {
    settle(input.threadId, input);
    return AsyncResult.success(undefined);
  });
  return { settle, load, items, [Symbol.dispose]: () => stack.dispose() };
}

async function open() {
  await page.viewport(1280, 900);
  await loadInbox();
  const screen = await render(
    <RegistryContext value={appAtomRegistry}>
      <AppSidebarLayout>
        <Profiler id="page" onRender={() => (state.pageRenders += 1)}>
          <ThreadBehind />
        </Profiler>
      </AppSidebarLayout>
    </RegistryContext>,
  );
  screen.getByRole("textbox", { name: "Message" }).element().focus();
  await userEvent.keyboard("{Control>}{Shift>}k{/Shift}{/Control}");
  await expect.element(panel()).toBeVisible();
  await Promise.all(
    document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
  );
  return screen;
}

const panel = () => page.getByRole("dialog", { name: "Your turn" });
const entry = (id: string) => page.getByRole("group", { name: `Thread ${id}`, exact: true });
const top = (id: string) => entry(id).element().getBoundingClientRect().top;
const answers = () =>
  state.respond.mock.calls.map(([{ input }]) => [input.threadId, input.decision ?? input.answers]);
/** A key pressed just as an entry gets the keyboard is not meant for it. */
const settleKeys = () => void (state.skippedMs += APPROVAL_KEY_GUARD_MS);

it("settles everything from the keyboard, says so and gives the focus back", async () => {
  using _app = workstation(["one", "approval"], ["two", "question"], ["three", "approval"]);
  await using screen = await open();
  await expect.element(entry("one")).toHaveFocus();
  settleKeys();
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await expect.element(page.getByText("Approved · run one")).toBeVisible();
  await expect.element(entry("two")).toHaveFocus();
  await userEvent.keyboard("2{Enter}");
  await expect.element(page.getByText("Answered · A month")).toBeVisible();
  settleKeys();
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  await expect.element(page.getByText("Declined · run three")).toBeVisible();
  expect(answers()).toEqual([
    ["one", "accept"],
    ["two", { keep: "A month" }],
    ["three", "decline"],
  ]);
  await expect.element(page.getByRole("heading", { name: "All done" })).toBeVisible();
  await expect.element(panel(), { timeout: 4_000 }).not.toBeInTheDocument();
  await expect.element(screen.getByRole("textbox", { name: "Message" })).toHaveFocus();
});

it("moves between entries with the arrows and opens a thread with Enter", async () => {
  using _app = workstation(["one", "approval"], ["two", "plan"]);
  await using _screen = await open();
  await userEvent.keyboard("{ArrowUp}{ArrowDown}{ArrowDown}");
  await expect.element(entry("two")).toHaveFocus();
  await expect.element(entry("two").getByRole("button", { name: "Read the plan" })).toBeVisible();
  // A plan has nothing to approve from here.
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  expect(state.respond).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}");
  expect(state.open).toHaveBeenCalledWith("two");
  await expect.element(panel()).not.toBeInTheDocument();
});

it("keeps every entry in place under the pointer, so a second press answers nothing else", async () => {
  using _app = workstation(["one", "approval"], ["two", "approval"], ["three", "approval"]);
  await using _screen = await open();
  const before = ["two", "three"].map(top);
  const approve = entry("one").getByRole("button", { name: /^Approve/ });
  await userEvent.dblClick(approve);
  await expect.element(page.getByText("Approved · run one")).toBeVisible();
  expect(["two", "three"].map(top)).toEqual(before);
  expect(answers()).toEqual([["one", "accept"]]);
  // Room is given back once the pointer has left, and not taken again when it returns.
  await userEvent.hover(page.getByRole("textbox", { name: "Message" }));
  await vi.waitFor(() => expect(top("two")).toBeLessThan(before[0]! - 100));
  await vi.waitFor(() => expect(entry("one").element().getBoundingClientRect().height).toBe(32));
  const folded = top("two");
  await userEvent.hover(entry("two"));
  for (const animation of document.getAnimations()) animation.finish();
  expect(top("two")).toBe(folded);
});

it("keeps the entry the keys answer in view while the pointer rests on the list", async () => {
  const ids = ["one", "two", "three", "four", "five", "six"];
  using _app = workstation(...ids.map((id) => [id, "approval"] as const));
  await using _screen = await open();
  await userEvent.hover(entry("two"));
  for (const id of ids.slice(0, 5)) {
    settleKeys();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await expect.element(page.getByText(`Approved · run ${id}`)).toBeInTheDocument();
  }
  await expect.element(entry("six")).toHaveFocus();
  await expect.element(entry("six").getByRole("button", { name: /^Approve/ })).toBeInViewport();
});

it("shows what was decided elsewhere and never an error, then forgets it when opened again", async () => {
  using app = workstation(["one", "approval"], ["two", "approval"]);
  await using _screen = await open();
  await act(() => app.settle("one", { decision: "decline" }));
  await expect.element(page.getByText("Declined · run one")).toBeVisible();
  await expect.element(entry("two")).toHaveFocus();
  await expect.element(panel().getByRole("alert")).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(panel()).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: "1 thread needs you" }));
  await expect.element(entry("two")).toBeVisible();
  await expect.element(page.getByText("Declined · run one")).not.toBeInTheDocument();
});

it.each([
  { name: "without permission", denied: true, phase: "connected", says: /cannot answer requests/ },
  { name: "while offline", denied: false, phase: "offline", says: /is offline/ },
])("says why it cannot answer $name, and offers no buttons", async ({ denied, phase, says }) => {
  using _app = workstation(["one", "approval"], ["two", "question"]);
  state.denied = denied;
  state.phase = phase;
  await using _screen = await open();
  await expect.element(entry("one").getByText(says)).toBeVisible();
  await expect.element(entry("two").getByText(says)).toBeVisible();
  await expect.element(entry("one").getByText("run one")).toBeVisible();
  await expect
    .element(panel().getByRole("button", { name: /Approve|Decline|Submit/ }))
    .not.toBeInTheDocument();
  settleKeys();
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await userEvent.keyboard("{ArrowDown}1");
  expect(state.respond).not.toHaveBeenCalled();
});

it("moves nothing as requests arrive, and holds back what stands below a question until then", async () => {
  using app = workstation(["one", "approval"], ["two", "question"], ["three", "plan"]);
  for (const { thread } of app.items) appAtomRegistry.set(detailsAtom(threadKey(thread)), null);
  await using _screen = await open();
  const before = ["one", "two"].map(top);
  await expect
    .element(page.getByRole("group", { name: "Thread three", includeHidden: true }))
    .not.toBeVisible();
  await act(() => app.load("two"));
  await expect.element(entry("three")).toBeVisible();
  await act(() => app.load("one"));
  await expect.element(entry("one").getByText("run one")).toBeVisible();
  expect(["one", "two"].map(top)).toEqual(before);
});

it("closes on the count and on a press outside, and renders neither the thread list nor the page", async () => {
  using _app = workstation(["one", "approval"]);
  await using _screen = await open();
  await userEvent.keyboard("{Escape}");
  await expect.element(panel()).not.toBeInTheDocument();
  const renders = [state.sidebarRenders, state.pageRenders];
  const count = page.getByRole("button", { name: "1 thread needs you" });
  await userEvent.click(count);
  await expect.element(entry("one")).toBeVisible();
  await userEvent.click(count);
  await expect.element(panel()).not.toBeInTheDocument();
  await userEvent.click(count);
  await expect.element(entry("one")).toBeVisible();
  await userEvent.click(page.getByRole("textbox", { name: "Message" }));
  await expect.element(panel()).not.toBeInTheDocument();
  expect([state.sidebarRenders, state.pageRenders]).toEqual(renders);
});

it("keeps the keys to itself wherever in the panel the focus is", async () => {
  using _app = workstation(["one", "approval"], ["two", "approval"], ["three", "approval"]);
  await using _screen = await open();
  settleKeys();
  await userEvent.click(page.getByRole("heading", { name: /^Your turn/ }));
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await expect.element(page.getByText("Approved · run one")).toBeVisible();
  settleKeys();
  page.getByRole("button", { name: "Pop out" }).element().focus();
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await expect.element(page.getByText("Approved · run two")).toBeVisible();
  settleKeys();
  await expect.element(entry("three")).toHaveFocus();
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  await expect.element(page.getByText("Declined · run three")).toBeVisible();
  expect(state.answeredBehind).not.toHaveBeenCalled();
  await userEvent.hover(page.getByRole("textbox", { name: "Message" }));
  await expect.element(panel(), { timeout: 4_000 }).not.toBeInTheDocument();
  // Closed, the keys are the thread's again.
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  expect(state.answeredBehind).toHaveBeenCalledOnce();
});

it("keeps the keyboard through a request with two questions", async () => {
  using _app = workstation(["one", "questions"], ["two", "approval"]);
  await using _screen = await open();
  await userEvent.keyboard("1{Enter}");
  await expect.element(entry("one").getByText("What happens then?")).toBeVisible();
  await expect.element(entry("one")).toHaveFocus();
  await userEvent.keyboard("3{Enter}");
  await vi.waitFor(() => expect(answers()).toEqual([["one", { keep: "A week", then: "Forever" }]]));
  await expect.element(entry("two")).toHaveFocus();
});

it("gives the keyboard back to the first entry after a press on the last", async () => {
  using _app = workstation(["one", "approval"], ["two", "approval"], ["three", "approval"]);
  await using _screen = await open();
  await userEvent.click(entry("three").getByRole("button", { name: /^Approve/ }));
  await expect.element(page.getByText("Approved · run three")).toBeVisible();
  await expect.element(entry("one")).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(entry("two")).toHaveFocus();
});

it("moves nothing when a press on an option gives its entry the keyboard", async () => {
  using _app = workstation(["one", "approval"], ["two", "questions"], ["three", "approval"]);
  await using _screen = await open();
  const option = entry("two").getByRole("button", { name: /^Forever/ });
  // The list ends in the middle of this entry, so a press on the option finds it scrolled to.
  option.element().scrollIntoView({ block: "nearest" });
  const places = () => [option.element().getBoundingClientRect().top, top("three")];
  const before = places();
  option.element().focus();
  await expect.element(entry("two")).toHaveAttribute("data-active");
  expect(places()).toEqual(before);
  await userEvent.click(option);
  await expect.element(option).toHaveAttribute("aria-pressed", "true");
});

it("lets go of a request whose thread was put away elsewhere, and is then done", async () => {
  using _app = workstation(["one", "approval"], ["two", "approval"]);
  await using _screen = await open();
  await act(() =>
    appAtomRegistry.update(itemsAtom, (current) =>
      current.filter((waiting) => waiting.thread.threadId !== "one"),
    ),
  );
  await expect.element(page.getByText("No longer waiting · run one")).toBeVisible();
  await expect.element(entry("two")).toHaveFocus();
  {
    using _timers = fakeTimers();
    await userEvent.click(entry("two").getByRole("button", { name: /^Approve/ }));
    const title = page.getByRole("heading", { name: "All done" });
    await expect.element(title).toBeVisible();
    // It stays while the pointer rests on it, also beside the list.
    await userEvent.hover(title);
    await act(() => vi.advanceTimersByTime(10_000));
    await expect.element(panel()).toBeVisible();
    expect(useInboxStore.getState().view.kind).toBe("panel");
  }
  await userEvent.hover(page.getByRole("textbox", { name: "Message" }));
  await expect.element(panel(), { timeout: 4_000 }).not.toBeInTheDocument();
});

it("keeps the keys in a window of its own after a press beside the list", async () => {
  using _app = workstation(["one", "approval"], ["two", "approval"]);
  await using _screen = await open();
  const frame = document.createElement("iframe");
  document.body.append(frame);
  using stack = new DisposableStack();
  stack.defer(() => frame.remove());
  const target = frame.contentWindow!;
  await act(() => useInboxStore.setState({ view: { kind: "window", target } }));
  const active = () =>
    target.document.querySelector("[data-active]")?.getAttribute("aria-label") ?? null;
  await vi.waitFor(() => expect(active()).toBe("Thread one"));
  const { body } = target.document;
  (target.document.activeElement as HTMLElement | null)?.blur();
  const press = (init: KeyboardEventInit) =>
    act(() => body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));
  await press({ key: "ArrowDown" });
  await vi.waitFor(() => expect(active()).toBe("Thread two"));
  settleKeys();
  await press({ key: "Enter", ctrlKey: true });
  await vi.waitFor(() => expect(answers()).toEqual([["two", "accept"]]));
});

it("ends in the middle of an entry while more follow, and keeps that height in use", async () => {
  const kinds = ["a", "b", "c", "d", "e", "f"].map((id) => [id, "approval"] as const);
  using _station = workstation(...kinds);
  await using _screen = await open();
  const list = panel().getByRole("group", { name: "Your turn", exact: true });
  const edge = () => list.element().getBoundingClientRect().bottom;
  const cut = kinds
    .map(([id]) => entry(id).element().getBoundingClientRect())
    .find((rect) => rect.top < edge() && rect.bottom > edge())!;
  expect(Math.abs(edge() - (cut.top + cut.height / 2))).toBeLessThanOrEqual(2);

  const before = edge();
  settleKeys();
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await expect.poll(answers).toEqual([["a", "accept"]]);
  await Promise.all(document.getAnimations().map((animation) => animation.finished));
  expect(edge()).toBe(before);
});

it("keeps the thread's title quieter than what it asks", async () => {
  using _station = workstation(["a", "question"]);
  await using _screen = await open();
  const title = getComputedStyle(entry("a").getByRole("button", { name: "Thread a" }).element());
  const question = getComputedStyle(entry("a").getByText("Keep builds how long?").element());
  expect(Number.parseFloat(title.fontSize)).toBeLessThan(Number.parseFloat(question.fontSize));
  expect(title.color).not.toBe(question.color);
});
