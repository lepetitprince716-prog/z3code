import type { KeybindingCommand, ResolvedKeybindingsConfig } from "@t3tools/contracts";
import { type ReactNode, useEffect, useState } from "react";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import { isPreviewFocused } from "~/lib/previewFocus";
import { surfaceShortcutKey } from "~/lib/surfaceShortcutKey";
import { render } from "../../../test/render";
import { AlertDialog, AlertDialogPopup, AlertDialogTitle } from "../ui/alert-dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import type { ChatComposerHandle } from "./ChatComposer";
import { useChatShortcuts } from "./useChatShortcuts";

const shortcutContext = {
  terminalFocus: false,
  terminalOpen: false,
  previewFocus: false,
  isWeb: true,
  isDesktop: false,
  modelPickerOpen: false,
};

const focusOnMount = (element: HTMLElement | null) => element?.focus();

const ctrl = (key: string, command: KeybindingCommand, shiftKey = false) => ({
  command,
  shortcut: { key, metaKey: false, ctrlKey: true, shiftKey, altKey: false, modKey: false },
});

// Stands in for the right panel's launcher, which needs the whole app around it. Like the
// real one it takes focus, advertises its letters in `data-surface-launcher-keys`, and
// claims one from its own window capture listener unless the key was already handled.
function Launcher(props: { keys: string; received: string[] }) {
  useEffect(() => {
    const claim = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const key = surfaceShortcutKey(event);
      if (key === null || !props.keys.toLowerCase().includes(key)) return;
      event.preventDefault();
      props.received.push(event.key);
    };
    window.addEventListener("keydown", claim, true);
    return () => window.removeEventListener("keydown", claim, true);
  }, [props.keys, props.received]);
  return (
    <div
      ref={focusOnMount}
      tabIndex={0}
      aria-label="Open a panel"
      data-surface-launcher-keys={props.keys}
    />
  );
}

// The chat's shortcut listener registers when the chat mounts, so a launcher that opens
// later registers after it. Tests mount the chat first and add the launcher by rerendering.
function Chat(props: {
  composerKeys: string[];
  launcher?: { keys: string; received: string[] };
  finds?: string[];
  toggles?: string[];
  stops?: string[];
  findCloses?: string[];
  scriptKeybindings?: ResolvedKeybindingsConfig;
  scriptsRan?: string[];
  queued?: string[];
}) {
  useChatShortcuts({
    enabled: true,
    keybindings: [
      ctrl("f", "chat.find"),
      ctrl("m", "modelPicker.toggle", true),
      ctrl("x", "thread.stop", true),
      ...compileResolvedKeybindingsConfig([
        { key: "ctrl+shift+enter", command: "thread.steerQueuedMessage" },
        { key: "alt+arrowup", command: "thread.editQueuedMessage" },
      ]),
    ],
    scriptKeybindings: props.scriptKeybindings ?? [],
    getShortcutContext: () => shortcutContext,
    threadFindActive: props.findCloses !== undefined,
    // The stand-in composer implements only the methods these shortcut tests invoke.
    composerRef: {
      current: {
        insertTextAtEnd: (key: string) => {
          props.composerKeys.push(key);
          return true;
        },
        isModelPickerOpen: () => false,
        toggleModelPicker: () => void props.toggles?.push("main"),
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    branchToolbarRef: { current: null },
    closeThreadFind: () => void props.findCloses?.push("main"),
    commands: {
      "chat.find": () => void props.finds?.push("main"),
      "thread.stop": () => void props.stops?.push("main"),
      "thread.steerQueuedMessage": () => void props.queued?.push("main steer"),
      "thread.editQueuedMessage": () => void props.queued?.push("main edit"),
    },
    fallback: (command) =>
      props.scriptsRan ? () => void props.scriptsRan?.push(command) : undefined,
  });
  return props.launcher ? <Launcher {...props.launcher} /> : null;
}

// router: false because the chat shortcuts and the launcher stand-in never navigate.
const options = { router: false } as const;

it("leaves the launcher's letters to the launcher, in either case", async () => {
  const composerKeys: string[] = [];
  const received: string[] = [];
  await using screen = await render(<Chat composerKeys={composerKeys} />, options);
  await screen.rerender(<Chat composerKeys={composerKeys} launcher={{ keys: "BT", received }} />);

  await userEvent.keyboard("tT");

  expect(received).toEqual(["t", "T"]);
  expect(composerKeys).toEqual([]);
});

it("still types other letters into the composer while the launcher is open", async () => {
  const composerKeys: string[] = [];
  const received: string[] = [];
  await using screen = await render(<Chat composerKeys={composerKeys} />, options);
  await screen.rerender(<Chat composerKeys={composerKeys} launcher={{ keys: "BT", received }} />);

  await userEvent.keyboard("a");

  expect(composerKeys).toEqual(["a"]);
  expect(received).toEqual([]);
});

const sideChatKeybindings: ResolvedKeybindingsConfig = [
  ctrl("m", "modelPicker.toggle", true),
  ctrl("x", "thread.stop", true),
  // The default find and queue rules, with ctrl for mod so they match on every platform.
  ...compileResolvedKeybindingsConfig([
    { key: "ctrl+f", command: "chat.find", when: "!terminalFocus && !previewFocus" },
    { key: "ctrl+shift+enter", command: "thread.steerQueuedMessage", when: "!terminalFocus" },
    { key: "alt+arrowup", command: "thread.editQueuedMessage", when: "composerFocus" },
  ]),
];

// A side chat in the main chat's right panel: only its pane's find and queue, and its composer's
// own chords. Passing `findCloses` opens its find.
function SideChat(props: {
  toggles: string[];
  stops: string[];
  finds?: string[];
  findCloses?: string[];
  queued?: string[];
}) {
  const [composerElement, setComposerElement] = useState<HTMLDivElement | null>(null);
  useChatShortcuts({
    enabled: false,
    embedded: true,
    composerElement,
    keybindings: sideChatKeybindings,
    scriptKeybindings: [],
    getShortcutContext: () => ({
      ...shortcutContext,
      previewFocus: isPreviewFocused(),
      composerFocus: document.activeElement?.getAttribute("aria-label") === "Side chat composer",
    }),
    threadFindActive: props.findCloses !== undefined,
    composerRef: {
      current: {
        isModelPickerOpen: () => false,
        toggleModelPicker: () => props.toggles.push("model"),
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    branchToolbarRef: { current: null },
    closeThreadFind: () => void props.findCloses?.push("side"),
    commands: {
      "thread.stop": () => void props.stops.push("stop"),
      "chat.find": () => void props.finds?.push("side"),
      "thread.steerQueuedMessage": () => void props.queued?.push("side steer"),
      "thread.editQueuedMessage": () => void props.queued?.push("side edit"),
    },
    fallback: () => undefined,
  });
  return (
    <>
      <div data-preview-panel-mode="inline">
        <div data-side-chat-pane>
          <input aria-label="Side chat find" />
          <div tabIndex={0} aria-label="Side chat timeline">
            Conversation
          </div>
          <Menu>
            <MenuTrigger>Side chat actions</MenuTrigger>
            <MenuPopup>
              <MenuItem>Copy</MenuItem>
            </MenuPopup>
          </Menu>
          <div ref={setComposerElement}>
            <textarea aria-label="Side chat composer" />
          </div>
        </div>
      </div>
      <textarea aria-label="Main composer" />
    </>
  );
}

it("runs a side chat's composer chords only from its composer, and never thread.stop", async () => {
  const toggles: string[] = [];
  const stops: string[] = [];
  await using screen = await render(<SideChat toggles={toggles} stops={stops} />, options);

  await userEvent.click(screen.getByLabelText("Side chat composer"));
  await userEvent.keyboard("{Control>}{Shift>}MX{/Shift}{/Control}");
  await userEvent.click(screen.getByLabelText("Main composer"));
  await userEvent.keyboard("{Control>}{Shift>}M{/Shift}{/Control}");

  expect(toggles).toEqual(["model"]);
  expect(stops).toEqual([]);
});

it("steers and edits the side chat's own queue from its pane, not the main chat's", async () => {
  const queued: string[] = [];
  await using screen = await render(
    <>
      <Chat composerKeys={[]} queued={queued} />
      <SideChat toggles={[]} stops={[]} queued={queued} />
    </>,
    options,
  );

  await userEvent.click(screen.getByLabelText("Side chat composer"));
  await userEvent.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}");
  await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
  await userEvent.click(screen.getByLabelText("Side chat timeline"));
  await userEvent.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}");

  expect(queued).toEqual(["side steer", "side edit", "side steer"]);
});

const ctrlAlt = (key: string, command: KeybindingCommand) => ({
  command,
  shortcut: { key, metaKey: false, ctrlKey: true, shiftKey: false, altKey: true, modKey: false },
});

// The main chat's window listener while focus sits in a side chat pane in its right panel.
function ChatWithSideChatPane(props: { ran: string[] }) {
  useChatShortcuts({
    enabled: true,
    keybindings: [
      ctrlAlt("b", "rightPanel.toggle"),
      ctrlAlt("k", "rightPanel.close"),
      ctrlAlt("e", "rightPanel.toggleMaximized"),
      ctrl("j", "terminal.toggle"),
      ctrl("x", "thread.stop", true),
    ],
    scriptKeybindings: [],
    getShortcutContext: () => shortcutContext,
    threadFindActive: false,
    composerRef: {
      current: {
        insertTextAtEnd: (key: string) => {
          props.ran.push(`typed ${key}`);
          return true;
        },
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    branchToolbarRef: { current: null },
    closeThreadFind: () => {},
    commands: {
      "rightPanel.toggle": () => void props.ran.push("toggle"),
      "rightPanel.close": () => void props.ran.push("close"),
      "rightPanel.toggleMaximized": () => void props.ran.push("maximize"),
      "terminal.toggle": () => void props.ran.push("terminal"),
      "thread.stop": () => void props.ran.push("stop"),
    },
    fallback: () => undefined,
  });
  return (
    <div data-side-chat-pane>
      <div role="region" aria-label="Conversation" tabIndex={0}>
        A side chat message
      </div>
      <textarea aria-label="Message Side chat" />
    </div>
  );
}

it("runs right panel commands from inside a side chat pane, but not thread commands", async () => {
  const ran: string[] = [];
  await using screen = await render(<ChatWithSideChatPane ran={ran} />, options);

  await userEvent.click(screen.getByLabelText("Message Side chat"));
  await userEvent.keyboard("{Control>}{Alt>}BK{/Alt}{/Control}");
  await userEvent.keyboard("{Control>}{Shift>}X{/Shift}{/Control}");
  await userEvent.click(screen.getByRole("region", { name: "Conversation" }));
  await userEvent.keyboard("{Control>}{Alt>}B{/Alt}{/Control}");
  await userEvent.keyboard("q");

  expect(ran).toEqual(["toggle", "close", "toggle"]);
});

const approvalKeys = compileResolvedKeybindingsConfig([
  { key: "ctrl+enter", command: "approval.accept" },
  { key: "ctrl+backspace", command: "approval.decline" },
]);

// A chat that waits for an approval. A side chat stands in a pane, in a sheet when `sheet`.
function Waiting(props: { name: string; answered: string[]; side?: boolean; sheet?: boolean }) {
  const [composerElement, setComposerElement] = useState<HTMLElement | null>(null);
  useChatShortcuts({
    enabled: !props.side,
    embedded: props.side ?? false,
    composerElement,
    keybindings: approvalKeys,
    scriptKeybindings: [],
    getShortcutContext: () => ({
      ...shortcutContext,
      composerFocus: composerElement?.contains(document.activeElement) ?? false,
    }),
    threadFindActive: false,
    composerRef: { current: null },
    branchToolbarRef: { current: null },
    closeThreadFind: () => {},
    commands: {
      "approval.accept": () => void props.answered.push(`${props.name} accept`),
      "approval.decline": () => void props.answered.push(`${props.name} decline`),
    },
    fallback: () => undefined,
  });
  const composer = (
    <div ref={setComposerElement}>
      <textarea aria-label={`Message ${props.name}`} />
    </div>
  );
  if (!props.side) return composer;
  const pane = <div data-side-chat-pane={props.name}>{composer}</div>;
  return props.sheet ? (
    <div role="dialog" data-slot="sheet-popup" data-open="">
      {pane}
    </div>
  ) : (
    pane
  );
}

it("answers the request of the chat that has the keyboard, also when a sheet holds a side chat", async () => {
  const answered: string[] = [];
  const chats = (sheet: boolean) => (
    <>
      <Waiting name="main" answered={answered} />
      <Waiting key={String(sheet)} name="side" answered={answered} side sheet={sheet} />
    </>
  );
  await using screen = await render(chats(false), options);
  await userEvent.click(screen.getByLabelText("Message side"));
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await userEvent.click(screen.getByLabelText("Message main"));
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  expect(answered).toEqual(["side accept", "main decline"]);

  await screen.rerender(chats(true));
  await userEvent.click(screen.getByLabelText("Message side"));
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  expect(answered.slice(2)).toEqual(["side decline"]);
});

it("does not answer a request behind a dialog or a menu, but does beside a popover", async () => {
  const answered: string[] = [];
  const chat = (layer?: ReactNode) => (
    <>
      <Waiting name="main" answered={answered} />
      {layer}
    </>
  );
  await using screen = await render(chat(), options);
  await screen.rerender(
    chat(
      <AlertDialog open>
        <AlertDialogPopup>
          <AlertDialogTitle>Delete it?</AlertDialogTitle>
        </AlertDialogPopup>
      </AlertDialog>,
    ),
  );
  await expect.element(page.getByRole("alertdialog")).toBeVisible();
  await userEvent.keyboard("{Control>}{Enter}{/Control}");

  await screen.rerender(
    chat(
      <Menu open>
        <MenuTrigger>More</MenuTrigger>
        <MenuPopup>
          <MenuItem>Copy</MenuItem>
        </MenuPopup>
      </Menu>,
    ),
  );
  await expect.element(page.getByRole("menu")).toBeVisible();
  await userEvent.keyboard("{Control>}{Enter}{/Control}");

  await screen.rerender(chat(<div data-composer-drawer-layer="true">Stash</div>));
  await expect.element(page.getByText("Stash")).toBeVisible();
  await userEvent.keyboard("{Control>}{Enter}{/Control}");

  await screen.rerender(
    chat(
      <Popover open>
        <PopoverTrigger>Model</PopoverTrigger>
        <PopoverPopup data-chat-composer-floating-layer="true">Models</PopoverPopup>
      </Popover>,
    ),
  );
  await expect.element(page.getByText("Models")).toBeVisible();
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  expect(answered).toEqual([]);

  await screen.rerender(
    chat(
      <Popover open>
        <PopoverTrigger>Why</PopoverTrigger>
        <PopoverPopup>Because</PopoverPopup>
      </Popover>,
    ),
  );
  await expect.element(page.getByText("Because")).toBeVisible();
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  expect(answered).toEqual(["main accept"]);
});

it("does not answer a request behind the stash of its own chat, but does beside another chat's", async () => {
  const answered: string[] = [];
  const chats = (stashOf?: string) => (
    <>
      <Waiting name="main" answered={answered} />
      <Waiting name="side" answered={answered} side />
      <div data-composer-drawer-layer="true" data-side-chat={stashOf}>
        Stash
      </div>
    </>
  );
  await using screen = await render(chats(), options);
  for (const stashOf of [undefined, "side"]) {
    await screen.rerender(chats(stashOf));
    for (const name of ["main", "side"]) {
      await userEvent.click(screen.getByLabelText(`Message ${name}`));
      await userEvent.keyboard("{Control>}{Enter}{/Control}");
    }
  }
  expect(answered).toEqual(["side accept", "main accept"]);
});
