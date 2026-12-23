---
name: verify
description: Prove that a z3code code change works in the running app. Use before committing code and before calling a change done.
---

# Verify z3code

On a fresh cloud machine, run `bash scripts/cloud-setup.sh` first.

Run what your change touches. None of it calls a paid model.

1. **Any code:** `pnpm exec vp run check:changed`. It passes when the summary has no `FAIL` or `TIMEOUT`.
2. **Server, CLI, contracts or shared packages:** `pnpm exec vp run build`, then
   `node scripts/egress-check/run.ts --no-namespace`. Two built servers pair, open a project, finish
   a replayed turn in a new worktree and send a task from one to the other. It takes about two
   minutes and passes when it prints `egress-check: passed`.
3. **Anything a user sees:** `pnpm exec vp run scenarios <file name>` for the flow you changed, and
   write a scenario when none covers it. Then look at the result with the `test-z3code-app` skill.
   Both need Chromium.

These runs cover the main path. If your change is off it, drive the changed behavior yourself, with
the CLI or a scenario, and watch it work.

Report each command with its result. List what did not run and why, and never count it as passed. On
a cloud machine that is usually the browser part, macOS features and real providers. Packet counting
needs a kernel with the `dummy` network driver, so CI's Build job covers it.
