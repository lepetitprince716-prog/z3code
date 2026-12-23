import "~/index.css";

import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import { type ComponentProps, type ReactNode, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import type { PendingUserInput } from "../../session-logic";
import { BackgroundThreadContext } from "./backgroundThread";
import type { ChatComposerHandle } from "./ChatComposer";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { useChatShortcuts } from "./useChatShortcuts";

const threadRef = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("thread") };

const prompt: PendingUserInput = {
  requestId: RuntimeRequestId.make("question-shortcuts"),
  createdAt: "2026-10-31T00:00:00.000Z",
  dismissible: false,
  responseCapability: "live",
  questions: [
    {
      id: "question",
      header: "Rollout",
      question: "How should this ship?",
      options: [{ label: "Incremental", description: "One module at a time" }],
      multiSelect: true,
    },
  ],
};

function Panel({
  onToggleOption,
  ...props
}: Partial<ComponentProps<typeof ComposerPendingUserInputPanel>>) {
  const [open, setOpen] = useState(true);
  return (
    <ComposerPendingUserInputPanel
      prompt={prompt}
      cwd={undefined}
      threadRef={threadRef}
      isResponding={false}
      answers={{}}
      questionIndex={0}
      canAdvance={false}
      open={open}
      onOpenChange={setOpen}
      error={null}
      optionsOnly={false}
      onToggleOption={onToggleOption ?? vi.fn()}
      onAdvance={vi.fn()}
      onPrevious={vi.fn()}
      onDismiss={vi.fn()}
      {...props}
    />
  );
}

const panel = (onToggleOption: (questionId: string, optionValue: string) => void) => (
  <Panel onToggleOption={onToggleOption} />
);

it.each<{ focus: string; control: ReactNode; toggles: boolean }>([
  { focus: "a page button", control: <button type="button" aria-label="Focused" />, toggles: true },
  {
    focus: "a dialog",
    control: (
      <div role="dialog">
        <button type="button" aria-label="Focused" />
      </div>
    ),
    toggles: false,
  },
])(
  "digit shortcut with focus in $focus toggles an option: $toggles",
  async ({ control, toggles }) => {
    const onToggleOption = vi.fn(() => true);
    await using screen = await render(
      <>
        {control}
        {panel(onToggleOption)}
      </>,
    );
    await expect.element(screen.getByText("Incremental")).toBeVisible();
    screen.getByLabelText("Focused").element().focus();

    await userEvent.keyboard("1");

    expect(onToggleOption.mock.calls).toEqual(toggles ? [["question", "Incremental"]] : []);
  },
);

it("picks an option with Alt+1 from the answer box while keeping bare digits typing", async () => {
  const onToggleOption = vi.fn(() => true);
  await using screen = await render(
    <>
      <button type="button" aria-label="Outside" />
      <div contentEditable data-testid="composer-editor" role="textbox" aria-label="Answer" />
      {panel(onToggleOption)}
    </>,
  );
  const optionButton = screen.getByRole("button", { name: /Incremental/ });
  await expect.element(optionButton.getByText(/^1$/)).toBeVisible();

  screen.getByLabelText("Answer").element().focus();
  await expect.element(optionButton.getByText(/^(?:⌥|Alt\+)1$/)).toBeVisible();

  await userEvent.keyboard("{Alt>}1{/Alt}");
  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(screen.getByLabelText("Answer").element().textContent).toBe("");

  await userEvent.keyboard("{Meta>}1{/Meta}{Alt>}{Shift>}1{/Shift}{/Alt}1");
  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(screen.getByLabelText("Answer").element().textContent).toBe("1");

  screen.getByLabelText("Outside").element().focus();
  await expect.element(optionButton.getByText(/^1$/)).toBeVisible();
});

it.each<{ focus: string; html: string; nested?: boolean; typed: string; toggles: boolean }>([
  {
    focus: "a file editor",
    html: '<div data-focus contenteditable="true"></div>',
    typed: "1",
    toggles: false,
  },
])(
  "digit shortcut with focus in $focus inside a shadow root toggles an option: $toggles",
  async ({ html, nested, typed, toggles }) => {
    const onToggleOption = vi.fn(() => true);
    await using screen = await render(
      <>
        <div data-testid="shadow-host" />
        {panel(onToggleOption)}
      </>,
    );
    await expect.element(screen.getByText("Incremental")).toBeVisible();
    let root = screen.getByTestId("shadow-host").element().attachShadow({ mode: "open" });
    if (nested)
      root = root.appendChild(document.createElement("div")).attachShadow({ mode: "open" });
    root.innerHTML = html;
    const focused = root.querySelector<HTMLElement>("[data-focus]")!;
    focused.focus();

    await userEvent.keyboard("1");

    expect(onToggleOption.mock.calls).toEqual(toggles ? [["question", "Incremental"]] : []);
    expect("value" in focused ? focused.value : focused.textContent).toBe(typed);
  },
);

function PanelWithChatShortcuts({
  composerKeys,
  onToggleOption,
}: {
  composerKeys: string[];
  onToggleOption: (questionId: string, optionValue: string) => void;
}) {
  useChatShortcuts({
    enabled: true,
    keybindings: [],
    scriptKeybindings: [],
    getShortcutContext: () => ({
      terminalFocus: false,
      terminalOpen: false,
      previewFocus: false,
      isWeb: true,
      isDesktop: false,
      modelPickerOpen: false,
    }),
    threadFindActive: false,
    composerRef: {
      current: {
        insertTextAtEnd: (key: string) => {
          composerKeys.push(key);
          return true;
        },
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    branchToolbarRef: { current: null },
    closeThreadFind: () => {},
    commands: {},
    fallback: () => undefined,
  });
  return (
    <>
      <div tabIndex={0} aria-label="Timeline">
        Timeline
      </div>
      {panel(onToggleOption)}
    </>
  );
}

it("lets active option digits answer the question before type-to-focus types into the composer", async () => {
  const composerKeys: string[] = [];
  const onToggleOption = vi.fn(() => true);
  await using screen = await render(
    <PanelWithChatShortcuts composerKeys={composerKeys} onToggleOption={onToggleOption} />,
  );
  await expect.element(screen.getByText("Incremental")).toBeVisible();

  await userEvent.click(screen.getByLabelText("Timeline"));
  await userEvent.keyboard("12a");

  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(composerKeys).toEqual(["2", "a"]);

  await userEvent.click(screen.getByRole("button", { name: "Hide the question and its options" }));
  await userEvent.click(screen.getByLabelText("Timeline"));
  await userEvent.keyboard("1");

  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(composerKeys).toEqual(["2", "a", "1"]);
});

const rollout: PendingUserInput = {
  ...prompt,
  requestId: RuntimeRequestId.make("question-single"),
  questions: [
    {
      id: "question",
      header: "Rollout",
      question: "How should this ship?",
      options: [
        { label: "Incremental", description: "One module at a time" },
        { label: "At once", description: "Everything in one release" },
      ],
      multiSelect: false,
    },
  ],
};

it("only selects on a click or a digit, and sends the chosen option on Enter or Submit", async () => {
  const onAdvance = vi.fn();
  function Answering() {
    const [chosen, setChosen] = useState<string | null>(null);
    return (
      <Panel
        prompt={rollout}
        optionsOnly
        answers={chosen === null ? {} : { question: { selectedOptionValues: [chosen] } }}
        canAdvance={chosen !== null}
        onToggleOption={(_questionId, optionValue) => setChosen(optionValue)}
        onAdvance={onAdvance}
      />
    );
  }
  await using screen = await render(<Answering />);
  const option = (name: RegExp) => screen.getByRole("button", { name });
  await expect.element(screen.getByRole("button", { name: "Submit" })).toBeDisabled();

  await userEvent.click(option(/Incremental/));
  await expect.element(option(/Incremental/)).toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("2");
  await expect.element(option(/At once/)).toHaveAttribute("aria-pressed", "true");
  await expect.element(option(/At once/)).toHaveFocus();
  // Enter on another option chooses it; the answer goes out only from the chosen one.
  option(/Incremental/)
    .element()
    .focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(option(/Incremental/)).toHaveAttribute("aria-pressed", "true");
  expect(onAdvance).not.toHaveBeenCalled();

  await userEvent.keyboard("{Enter}");
  expect(onAdvance).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "Submit" }));
  expect(onAdvance).toHaveBeenCalledTimes(2);
});

it("sends the option a digit chose from the page on Enter, unless a control takes the key", async () => {
  const onAdvance = vi.fn();
  const answering = (chosen: string | null) => (
    <>
      <div tabIndex={0} aria-label="Timeline">
        Timeline
      </div>
      <button type="button">Elsewhere</button>
      <Panel
        prompt={rollout}
        answers={chosen === null ? {} : { question: { selectedOptionValues: [chosen] } }}
        canAdvance
        onAdvance={onAdvance}
      />
    </>
  );
  await using screen = await render(answering(null));
  screen.getByLabelText("Timeline").element().focus();
  await userEvent.keyboard("{Enter}");
  await screen.rerender(answering("At once"));
  screen.getByRole("button", { name: "Elsewhere" }).element().focus();
  await userEvent.keyboard("{Enter}");
  expect(onAdvance).not.toHaveBeenCalled();

  screen.getByLabelText("Timeline").element().focus();
  await userEvent.keyboard("{Enter}");
  expect(onAdvance).toHaveBeenCalledTimes(1);
});

it("takes a side chat's digits only from its own pane", async () => {
  const main = vi.fn();
  const side = vi.fn();
  await using screen = await render(
    <>
      <div tabIndex={0} aria-label="Timeline" />
      {panel(main)}
      <div role="dialog">
        <div data-side-chat-pane>
          <div tabIndex={0} aria-label="Side timeline" />
          <div contentEditable data-testid="composer-editor" role="textbox" aria-label="Answer" />
          <BackgroundThreadContext value>{panel(side)}</BackgroundThreadContext>
        </div>
      </div>
    </>,
  );
  await expect.element(screen.getByText("Incremental").first()).toBeVisible();
  screen.getByLabelText("Side timeline").element().focus();
  await userEvent.keyboard("1");
  expect([main.mock.calls.length, side.mock.calls.length]).toEqual([0, 1]);
  screen.getByLabelText("Answer").element().focus();
  await userEvent.keyboard("{Alt>}1{/Alt}");
  expect([main.mock.calls.length, side.mock.calls.length]).toEqual([0, 2]);
  screen.getByLabelText("Timeline", { exact: true }).element().focus();
  await userEvent.keyboard("1");
  expect([main.mock.calls.length, side.mock.calls.length]).toEqual([1, 2]);
});

it("names no key for options this connection cannot choose", async () => {
  await using screen = await render(<Panel disabled />);
  await expect.element(screen.getByRole("button", { name: /Incremental/ })).toBeDisabled();
  await expect.element(screen.getByText(/^1$/)).not.toBeInTheDocument();
});

it("starts a long question at its beginning when its first option is given the focus", async () => {
  await using screen = await render(
    <div data-your-turn-card className="flex h-48 flex-col">
      <Panel
        optionsOnly
        prompt={{
          ...rollout,
          questions: [
            { ...rollout.questions[0]!, question: "A line of the question.\n\n".repeat(20) },
          ],
        }}
      />
    </div>,
  );
  const option = screen.getByRole("button", { name: /Incremental/ }).element() as HTMLElement;
  const viewport = option.closest("[data-slot=scroll-area-viewport]")!;
  expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
  option.focus({ preventScroll: true });
  option.scrollIntoView({ block: "nearest" });
  await vi.waitFor(() => expect(viewport.scrollTop).toBe(0));

  await userEvent.keyboard("{Tab}");
  await expect.element(screen.getByRole("button", { name: /At once/ })).toHaveFocus();
  await vi.waitFor(() => expect(viewport.scrollTop).toBeGreaterThan(0));
});
