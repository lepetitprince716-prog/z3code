---
name: test-z3code-app
description: Test z3code's web UI in a browser against isolated development state. Use for browser verification, pairing recovery, and test fixtures.
---

# Test z3code web

Verify in a real browser, driven with the browser tools of your own harness.
z3code has no browser of its own.

## Start the app

Reuse this task's healthy dev server. Otherwise run
`vp run dev --no-seed --home-dir .z3code` from the repository root and retain its terminal session. Use the worktree's ignored
`.z3code` state and read the actual ports and pairing URL from the dev-runner output.
Never run against `~/.z3code/userdata` or set `VITE_HTTP_URL` or `VITE_WS_URL`.

Test with meaningful project and thread data. Read
[references/sqlite-fixtures.md](references/sqlite-fixtures.md) only when
inspecting or seeding SQLite. Stop the test server before direct fixture writes.

## Drive agent turns for free

Do not spend a paid model to see a turn render. `vp run dev` registers the
`Replay (dev)` provider, which replays recorded turns with simulated streaming
through the real adapter and orchestration. Its models are scenarios:
`showcase` covers thinking, a plan, tool calls, an approval, and markdown.
Press `Ctrl+Alt+Shift+R` for a picker (GNOME takes that key for screen
recording), call `window.t3dev.replay("showcase")` in the page, or run
`node apps/server/src/bin.ts thread start --base-dir .z3code --provider devReplay --model showcase <project> "go"`.
When the test needs real provider behavior, use that provider's cheapest
model, such as Haiku for Claude or Luna for Codex.

## Open it in a browser

Open the complete startup pairing URL once, then keep using the same tab. If
the token was consumed or expired, run `node apps/server/src/bin.ts pair --home-dir .z3code` for a
fresh one. Stop verification and explain the blocker only if you have no
browser you can drive.

## Verify and retain

Exercise the affected flow and capture the state that proves it works. Actually
look at the rendered result and think as a user using the feature. Check layout,
visual hierarchy, alignment, and end-to-end flow. Iterate on anything that
feels awkward or unfinished until you are satisfied before handing back. Keep
the server, state, and tab available while the user inspects or iterates.
An assistant turn ending is not teardown. Stop only processes you started,
using retained terminal sessions or captured PIDs.
