import {
  ChatAttachmentId,
  EnvironmentId,
  MessageId,
  ProviderInstanceId,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  startedTurn: null as ReturnType<typeof deferred<unknown>> | null,
}));

vi.mock(import("../../state/use-orchestration-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useOrchestrationCommand: (() => async (value: { readonly input: unknown }) => {
    state.startedTurn?.resolve(value.input);
    return AsyncResult.success(undefined);
  }) as never,
}));

import { render } from "../../../test/render";
import type { ComposerHandleRef } from "../../composerHandleContext";
import type { ChatMessage } from "../../types";
import { failedRunMessage, useComposerResume } from "./useComposerResume";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function setup() {
  const startedTurn = deferred<unknown>();
  state.startedTurn = startedTurn;
  return { startedTurn };
}

const threadA = ThreadId.make("thread:a");
const threadAModel = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.5" };
const threadBModel = { instanceId: ProviderInstanceId.make("claudeAgent"), model: "claude-opus" };

function composerShowing(selectedModelSelection: typeof threadAModel) {
  return { getSendContext: () => ({ selectedModelSelection }) } as never;
}

const failedRun = RunId.make("run:failed");
const failedMessage: ChatMessage = {
  id: MessageId.make("message:first"),
  role: "user",
  text: "Rebuild the index",
  attachments: [
    {
      type: "file",
      id: ChatAttachmentId.make("attachment-1"),
      name: "log.txt",
      mimeType: "text/plain",
      sizeBytes: 12,
    },
  ],
  runId: failedRun,
  streaming: false,
  createdBy: "user",
  createdAt: "2026-12-11T03:00:00.000Z",
  updatedAt: "2026-12-11T03:00:00.000Z",
};

function ResumeButton(props: {
  readonly composerRef: ComposerHandleRef;
  readonly persistSettings: () => Promise<AtomCommandResult<void, unknown>>;
}) {
  const { onResume, onRetry } = useComposerResume({
    environmentId: EnvironmentId.make("environment:test"),
    routeThreadKey: "environment:test:thread:a",
    currentRouteThreadKeyRef: { current: "environment:test:thread:a" },
    activeThread: { id: threadA } as never,
    resumableRunId: RunId.make("run:interrupted"),
    hasHeldQueuedRuns: false,
    canResume: true,
    isSendBusy: false,
    isRevertingCheckpoint: false,
    threadDetailLoading: false,
    activeEnvironmentUnavailable: false,
    runtimeMode: "full-access",
    localCheckoutBranchMismatch: null,
    composerRef: props.composerRef,
    persistThreadSettingsForNextTurn: props.persistSettings,
    clearUsageLimitsFor: () => undefined,
    scrollToEnd: () => undefined,
    setThreadError: () => undefined,
  });
  return (
    <>
      <button type="button" onClick={() => void onResume()}>
        Resume
      </button>
      <button type="button" onClick={() => void onRetry(failedMessage)}>
        Retry
      </button>
    </>
  );
}

it("continues on the resumed thread's model after the composer moves to another thread", async () => {
  const { startedTurn } = setup();
  const settingsPersisted = deferred<AtomCommandResult<void, unknown>>();
  // ChatView keeps one composer across thread routes, so its ref follows navigation.
  const composerRef: ComposerHandleRef = { current: composerShowing(threadAModel) };
  await using screen = await render(
    <ResumeButton composerRef={composerRef} persistSettings={() => settingsPersisted.promise} />,
  );

  await screen.getByRole("button", { name: "Resume" }).click();
  composerRef.current = composerShowing(threadBModel);
  settingsPersisted.resolve(AsyncResult.success(undefined));

  expect(await startedTurn.promise).toMatchObject({
    threadId: threadA,
    manualContinuationOfRunId: "run:interrupted",
    modelSelection: threadAModel,
  });
});

it("sends a failed run's message again, with its attachments, as a new turn", async () => {
  const { startedTurn } = setup();
  await using screen = await render(
    <ResumeButton
      composerRef={{ current: composerShowing(threadAModel) }}
      persistSettings={async () => AsyncResult.success(undefined)}
    />,
  );

  await screen.getByRole("button", { name: "Retry" }).click();

  const turn = await startedTurn.promise;
  expect(turn).toMatchObject({
    threadId: threadA,
    dispatchMode: "start",
    message: { text: "Rebuild the index", attachments: failedMessage.attachments },
  });
  expect(turn).not.toHaveProperty("manualContinuationOfRunId");
});

it("retries what the person asked, not a later steer or an agent's message", () => {
  const wake: ChatMessage = {
    ...failedMessage,
    id: MessageId.make("message:wake"),
    createdBy: "agent",
  };
  const steer: ChatMessage = { ...failedMessage, id: MessageId.make("message:steer") };
  expect(failedRunMessage([wake, failedMessage, steer], failedRun)).toBe(failedMessage);
  expect(failedRunMessage([wake], failedRun)).toBeUndefined();
});
