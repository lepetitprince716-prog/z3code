import { useRef } from "react";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { startWorkspaceFocus, workspaceAreaProps } from "../../lib/workspaceFocus";
import { useAnswerFocus } from "./useAnswerFocus";

interface Request {
  readonly options?: ReadonlyArray<string>;
  readonly canAnswer?: boolean;
  readonly approval?: boolean;
}

// The focus recovery of the page runs beside it, as in the app.
function Composer({ name, request = {} }: { name: string; request?: Request }) {
  const formRef = useRef<HTMLFormElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const { options, canAnswer = true, approval = false } = request;
  useAnswerFocus(formRef, () => boxRef.current?.focus(), {
    optionsOnly: options !== undefined,
    canAnswer,
  });
  return (
    <form ref={formRef} {...workspaceAreaProps("composer", 2)}>
      {approval ? <button type="button">{`Approve ${name}`}</button> : null}
      {options ? <button type="button">Hide the question</button> : null}
      {options?.map((option, index) => (
        <button
          key={option}
          type="button"
          disabled={!canAnswer}
          data-workspace-focus-default={index === 0 ? "" : undefined}
        >
          {option}
        </button>
      ))}
      <div data-chat-composer-body hidden={options !== undefined}>
        <textarea ref={boxRef} aria-label={name} />
      </div>
    </form>
  );
}

function Chats({ request, sheet = false }: { request: Request; sheet?: boolean }) {
  const side = (
    <div data-side-chat-pane="side">
      <Composer name="side" request={request} />
    </div>
  );
  return (
    <>
      <Composer name="main" />
      {sheet ? (
        <div role="dialog" tabIndex={-1}>
          {side}
        </div>
      ) : (
        side
      )}
    </>
  );
}

function focusRecovery(): Disposable {
  const stop = startWorkspaceFocus();
  return { [Symbol.dispose]: stop };
}

const button = (name: string) => page.getByRole("button", { name, exact: true });
const box = (name: string) => page.getByRole("textbox", { name, exact: true });
const focus = (element: Element) => act(() => (element as HTMLElement).focus());

it.each([false, true])(
  "keeps the keyboard in a side chat through its questions and approvals, in a sheet: %s",
  async (sheet) => {
    using _recovery = focusRecovery();
    await using screen = await render(<Chats request={{}} sheet={sheet} />);
    const show = (request: Request) => screen.rerender(<Chats request={request} sheet={sheet} />);
    await focus(box("side").element());

    await show({ options: ["Staging", "Production"] });
    await expect.element(button("Staging")).toHaveFocus();
    await show({ options: ["Unit tests", "End to end"] });
    await expect.element(button("Unit tests")).toHaveFocus();
    await show({});
    await expect.element(box("side")).toHaveFocus();

    await show({ approval: true });
    await focus(button("Approve side").element());
    await show({});
    await expect.element(box("side")).toHaveFocus();
  },
);

it("gives the first option the focus once it can be chosen", async () => {
  using _recovery = focusRecovery();
  const options = ["Staging", "Production"];
  await using screen = await render(<Chats request={{ options, canAnswer: false }} />);
  await focus(button("Hide the question").element());
  await screen.rerender(<Chats request={{ options }} />);
  await expect.element(button("Staging")).toHaveFocus();
});

it("leaves the focus alone when a side chat is asked while the main chat has it", async () => {
  using _recovery = focusRecovery();
  await using screen = await render(<Chats request={{}} />);
  await focus(box("main").element());
  await screen.rerender(<Chats request={{ options: ["Staging"], canAnswer: false }} />);
  await screen.rerender(<Chats request={{ options: ["Staging"] }} />);
  await expect.element(button("Staging")).toBeVisible();
  await expect.element(box("main")).toHaveFocus();
});
