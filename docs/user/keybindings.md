# Keybindings

Customize keyboard shortcuts in **Settings → Keybindings**. That page lists every available command ID and default binding.

To free a shortcut, choose **Unassign** from its row menu (**Reset to default** restores it).

> Note: `mod` means `Cmd` on macOS and `Ctrl` on Windows and Linux.

## Common composer shortcuts

| Action                      | Default         | Notes                                                                                                                                    |
| --------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Opposite queue/steer action | `mod+Enter`     | Uses the non-default follow-up behavior while a turn runs.                                                                               |
| Start thread in background  | `mod+Alt+Enter` | Also `mod+Enter` in a new thread; opens a fresh draft immediately.                                                                       |
| Send and go to next thread  | `mod+Enter`     | In an idle thread. Add `Shift` if sending needs `mod+Enter`.                                                                             |
| Send first queued message   | `Ctrl+Enter`    | On Windows/Linux: empty or unfocused composer, no request waiting. Otherwise `mod+Shift+Enter`. Steers if running, or starts a new turn. |
| Approve a request           | `mod+Enter`     | While the turn waits for approval and the composer is empty (`approval.accept`).                                                         |
| Decline a request           | `mod+Backspace` | Same conditions (`approval.decline`).                                                                                                    |
| Pick model                  | `mod+shift+m`   | `mod+shift+up/down` switches providers inside the picker.                                                                                |
| Pick a workstation          | `mod+shift+h`   | Bind **Composer: Next workstation** to step without a menu.                                                                              |
| Pick effort                 | `mod+shift+e`   | Bind **Composer: Increase effort** or **Composer: Decrease effort** to step without a menu.                                              |
| Pick permissions            | `mod+shift+a`   |                                                                                                                                          |
| Pick workspace mode         | `mod+shift+x`   | `mod+shift+l` reuses the previous worktree directly.                                                                                     |
| Pick Git branch             | `mod+shift+g`   |                                                                                                                                          |

Configure whether `Enter` sends or requires `mod+Enter` in **Settings → Chat → Send shortcut** (`Shift+Enter` always inserts a newline).

In the model picker, use `Left`/`Shift+Tab` to move to the provider list, `Right` to return to search or move into effort levels, and `Up`/`Down`/`Enter` to select.

## Copy a thread reference

- `mod+shift+c`: Copies a link to the current thread. Paste it into a composer to reference that thread.

Remap **Thread: Copy reference** in **Settings → Keybindings**.

## Go to the next thread that needs you

- `mod+shift+y`: Opens the thread that has waited longest for an approval, an answer or a plan decision. Press it again for the next one.

Remap **Thread: Next that needs you** in **Settings → Keybindings**.

## Answer what waits for you

- `mod+shift+k`: Opens **Your turn**, the list of approvals, questions and plans that wait for you. Press it again to close the list.

In the list:

- `Up` / `Down`: Moves to another request.
- `mod+enter` / `mod+backspace`: Approves or declines it.
- `1`–`9`: Chooses an option of a question. `Enter` then sends the answer.
- `Enter`: Opens the thread.

Remap **Your turn: Toggle** in **Settings → Keybindings**. The approval keys follow **Approval: Approve** and **Approval: Decline**.

## Find

- **Current thread** (`chat.find`, default `mod+f` outside terminals): Searches all messages and plans in the thread, the commands and file names shown in its steps, and the changed files listed under its answers (requires an up-to-date server). A match inside a folded turn, group or list opens it. Use `Enter` / `Shift+Enter` to step through matches and `Esc` to close.

## Edit the configuration file

Keybindings are stored on the workstation at `~/.z3code/userdata/keybindings.json` as a JSON array:

```json
[
  { "key": "mod+g", "command": "terminal.toggle" },
  { "key": "mod+shift+g", "command": "terminal.new", "when": "terminalFocus" }
]
```

New default bindings are added on startup without overwriting customized commands. Invalid rules are ignored; an unparseable file falls back to defaults. A rule for a command this version does not have stays in the file and has no effect.

### Rule shape and key syntax

Each rule requires `key` and `command`, plus an optional `when` condition. Project scripts use `script.{id}.run` (e.g. `script.test.run`).

Join modifiers and keys with `+` (`mod`, `cmd`/`meta`, `ctrl`/`control`, `alt`/`option`, `shift`).

### When conditions

Available context keys: `terminalFocus`, `terminalOpen`, `previewFocus`, `rightPanelOpen`, `modelPickerOpen`, `usagePageOpen`, `composerFocus`, `draftThreadRoute`, `turnRunning`, `approvalPending`, `composerEmpty`, `editableFocus`, `isMac`, `isWeb`. Unknown keys evaluate to `false`.

Combine conditions with logical negation, `&&`, `||` and parentheses. In this example the shortcut works only when the terminal is open but not focused:

```json
{ "key": "mod+j", "command": "terminal.toggle", "when": "terminalOpen && !terminalFocus" }
```

## Precedence

The last matching rule in `keybindings.json` wins, even across different commands. Place more specific rules after general ones.

## Commands with special behavior

- `thread.stop`: Interrupts the running turn (unbound by default).
- `thread.regenerateTitle`: Regenerates the focused thread's title (unbound by default).
- `thread.undo` (`mod+z`): Undoes recent sidebar actions (unpin, settle, snooze, archive, discard draft) within 5 seconds, including consecutive actions of the same kind.
- `navigation.back` (`mod+[`) / `navigation.forward` (`mod+]`): Moves through visited pages.
- `chat.new` / `chat.newLocal` / `chat.newWithoutProject` (`mod+alt+n`): Start new threads using your [new-thread defaults](./thread-sidebar.md#start-a-thread) or [without a project](./thread-sidebar.md#start-without-a-project).

## Reserved and platform shortcuts

- A browser tab keeps `mod+n`, `mod+t` and `mod+w` for itself, also with Shift. Menus and tooltips therefore name these shortcuts only when z3code runs as an installed app, where they all work. In a tab, use the second shortcut (`mod+shift+o` starts a thread) or bind another one.
- Keep the focus condition above for shortcuts that shouldn't intercept terminal input. `sidebar.toggle` ignores `Ctrl+B` inside terminals so `tmux` keeps its prefix (`Cmd+B` still works on macOS).
