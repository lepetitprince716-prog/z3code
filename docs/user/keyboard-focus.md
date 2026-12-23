# Keyboard focus

Navigate z3code's workspace, sidebar, and settings entirely from the keyboard. See [Keybindings](./keybindings.md) to customize shortcuts.

## Move between workspace areas

Press `F6` or `Shift+F6` to cycle between visible workspace areas: the Threads sidebar, conversation, composer, and open panels (or the section list and content pane in Settings). Each area remembers its last focused control, and hidden areas are skipped. An area that takes focus as a whole, such as an open file, then has a ring around it.

In a web browser, plain `F6` may focus the browser toolbar. Use `mod+F6` and `mod+Shift+F6` instead (`Cmd` on macOS, `Ctrl` elsewhere), or run **Focus next area** or **Focus previous area** from the command palette.

## Browse threads and settings

- `Tab`: Moves through each thread row and its actions.
- `Up` / `Down`: Moves between threads (or Settings sections) without opening them.
- `Enter`: Opens the focused thread or toggles a group.
- `Right` / `Left`: Expands and collapses groups.
- `F2`: Renames the focused thread.
- `Shift+F10` (or Context Menu key): Opens the focused thread's menu (`Esc` closes it).

## Resize panels

Move focus to the left edge of the right panel or the top edge of the terminal drawer with `Tab`. The arrow keys move the edge a step at a time, `Home` makes the panel as small as it gets and `End` as large.

## Focus behavior

- Closing the command palette returns focus to the composer in chat (or the previous control elsewhere).
- While the command palette or model picker is open, number shortcuts select its entries instead of switching threads.
- When a button gives way to what it brought, as **Reconnect** and **Find my projects** do, focus stays at that place on the page.
- If you resume typing in the composer while a terminal is starting, the composer keeps focus when the terminal finishes loading.
