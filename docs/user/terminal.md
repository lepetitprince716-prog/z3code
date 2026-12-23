# Terminal

z3code includes integrated terminals running on the workstation, with persistent scrollback across reconnects.

## Choose a shell

Set `Z3CODE_TERMINAL_SHELL` in the z3code server's environment to an executable name or full path (no quotes or arguments) to override the platform default shell for new terminals. This does not affect agent commands or project setup/settle scripts.

Example for Git Bash on Windows (PowerShell, then restart the z3code server):

```powershell
[Environment]::SetEnvironmentVariable('Z3CODE_TERMINAL_SHELL', 'C:\Program Files\Git\bin\bash.exe', 'User')
```

> Note: Use `bin\bash.exe`, not `git-bash.exe`. Remove with `$null` to restore the default.

## Tabs and splits

Open the terminal drawer from the button at the top right of a conversation, or open a terminal in the right panel. Terminals in the drawer are tabs above the output. The buttons beside them split the current terminal side by side or one above the other (up to four per group), and **+** starts a new one. Terminals that share a split sit together in one filled group. When the tabs outgrow the row, scroll them with the wheel or the two arrows beside them. Drag the drawer's top edge to change its height, or focus it and press `Up` or `Down`.

Close a terminal with the **×** on its tab.

## Scrollback and navigation

Each terminal retains up to **5,000 lines** and **8 MiB** of scrollback on the server.

| Action                     | macOS                              | Windows / Linux                            |
| -------------------------- | ---------------------------------- | ------------------------------------------ |
| Scroll page up/down        | `Shift+PageUp` / `Shift+PageDown`  | `Shift+PageUp` / `Shift+PageDown`          |
| Jump to start / latest     | `Cmd+Shift+Home` / `Cmd+Shift+End` | `Ctrl+Shift+Home` / `Ctrl+Shift+End`       |
| Select all retained output | `Cmd+A`                            | `Ctrl+Shift+A` (`Ctrl+A` stays shell home) |
| Next / previous terminal   | `Cmd+Shift+]` / `Cmd+Shift+[`      | `Ctrl+Alt+]` / `Ctrl+Alt+[`                |

## fish shell

z3code launches `fish` with `no-query-term` to avoid startup delays, which overrides universal `fish_features`. To keep custom flags or re-enable `query-term`, export `fish_features` in the environment that launches z3code.
