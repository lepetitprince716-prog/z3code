# Messages and context

Use the composer to send prompts, attach files, reference threads, invoke skills, and steer or queue follow-ups.

## Limits and large pastes

- **Message length**: Up to 120,000 characters.
- **Large pastes**: Pasting 32 KiB+ of text (or any paste that would exceed the message limit) turns it into a text-file attachment so it doesn't bloat the prompt. Use `Cmd+Shift+V` (Apple) or `Ctrl+Shift+V` (Windows/Linux) to paste inline instead.

## Formatting

The composer renders Markdown live as you type and reveals raw markers when your cursor enters styled text. The agent receives the exact Markdown you typed.

- Disable live styling, list continuation and nesting, and wrapping of selected text in **Settings → Chat → Rich text composer**.
- Standard Markdown triggers (`- `, `1. `, `- [ ] `, `> `, `# `, `---`, and ` ``` ` + Enter) create lists, quotes, headings, rules, and code blocks.
- In lists/quotes, `Shift+Enter` continues (or exits on an empty line), and `Tab` / `Shift+Tab` indents or outdents.
- In code blocks, `Enter` keeps indentation, `Tab` / `Shift+Tab` indents selected lines, and closing ` ``` ` + Enter (or two blank lines) exits the block.

## Attach files

Attach up to **100 files** per message:

- **Images**: Up to 10 MiB each, 80 MiB total per message. HEIC/HEIF photos are converted to JPEG, and oversized photos are resized automatically.
- **Other files (including videos)**: Up to 50 MiB each (subject to workstation limits). Video attachments pass a file path; only [Antigravity](./providers-antigravity.md#skills-and-attachments) sends supported videos natively to Gemini models.

Files upload to the workstation as soon as you attach them, and all uploads must finish before sending. Provider and model limits still apply.

- Drag, paste, or pick files. Reloading before an upload finishes requires re-attaching.

See [images and videos](#images-and-videos-in-messages) for previewing and saving media.

## Send while the agent is working

While a turn runs, the send button is labeled **Steer** or **Queue** to show what sending does. **Stop** stays to its right.

Choose your default follow-up behavior in **Settings → Chat → Follow-up behavior** (per client):

- **Queue**: Holds the message on the server for the next turn.
- **Steer**: Injects the message into the running turn (when supported by the agent).

Shortcuts while a turn is running:

- **Opposite action**: `Cmd+Enter` (macOS) or `Ctrl+Enter` (Windows/Linux) uses the non-default action. If your send shortcut already requires `Cmd/Ctrl+Enter`, add `Shift`.
- **Send oldest queued message now**: `Ctrl+Enter` sends the first queued message immediately outside the terminal and other text inputs (including while typing in the composer on macOS, or when the composer is empty and no request waits on Windows/Linux). `Cmd+Shift+Enter` (macOS) or `Ctrl+Shift+Enter` (Windows/Linux) works from anywhere outside the terminal, including while typing in the composer. Remap `thread.steerQueuedMessage` in **Settings → Keybindings**.

- **Edit most recently queued message**: `Option+Up` (macOS) or `Alt+Up` (Windows/Linux) at the start of the composer (`thread.editQueuedMessage`).

Slash commands (such as `/compact` or `/context`) wait for the current turn to finish rather than steering into it. [Goal](#goals) commands are the exception.

## Custom models and defaults

- **Remembered defaults**: z3code remembers the provider, model, and options you last picked for a new thread. Changing them in an existing thread only affects that thread. A project's configured model overrides this. Leaving reasoning level or service tier unset uses the provider's default. If that provider cannot run, a line under the composer says why, names the provider the thread uses instead, and links to its settings. A model you pick yourself stays selected.
- **Custom models**: Add unlisted models in **Settings → Providers → Models** (not supported for Antigravity, which uses its account catalog).
- **Rename a built-in model across all clients**: Add an entry in the server's `userdata/settings.json`:

```json
{
  "providerInstances": {
    "codex": {
      "driver": "codex",
      "config": { "customModels": [{ "slug": "gpt-5.5", "name": "Team GPT" }] }
    }
  }
}
```

## Quote an agent response

- Select text in an agent message or an expanded proposed plan and click **Cite** in the toolbar next to the selection. Click the pencil on the chip to add or edit a comment; click the chip to jump back to the source.

Quoted text and comments count toward the message length limit and are preserved across copy/paste and [stashed prompts](#prompt-stash).

## Recall a sent prompt

Press `ArrowUp` in an empty composer to recall earlier prompts in the thread. Older prompts load as you reach them. Press `ArrowDown` to move forward. Recall restores prompt text along with thread and workstation mentions. Editing a recalled prompt turns it into a normal draft.

## Suggested next prompt

Enable **Settings → Labs → Suggest next prompt** to show a predicted next message in the empty composer after a Claude or Codex turn completes.

- Press `Tab` or `Right Arrow` to accept or `Escape` to dismiss.
- Each suggestion uses one cached request against your plan's usage. Claude skips suggestions on the first turn and near usage limits.
- Codex requires CLI version 0.165+ (update the CLI in a terminal). Open Claude threads pick up the setting after restarting.

## Edit an earlier prompt

Select **Edit from here** under a sent message to rewind the conversation to before that message and return it to the composer:

- **Revert and keep changes**: Rewinds the conversation only.
- **Revert files too**: Restores workspace files to the checkpoint before that message (including your own edits). Only available for worktree threads when no other thread or active session shares that directory.

Rewinding removes later messages from the active thread and provider history (requires provider rewind support), but cannot undo external actions or separate provider memory.

## Prompt stash

Press `Cmd+S` (macOS) or `Ctrl+S` (Windows/Linux) to stash the current draft and its attachments (wait for uploads to finish first). Press the same shortcut in an empty composer to restore the stash (or open the stash menu if you have multiple).

- The bookmark in the message box shows how many prompts are stashed. Select it to open the stash menu.
- Holds up to 100 prompts in browser storage; stashes are never auto-deleted.
- Stashes with uploaded files must be restored on their original workstation. Uploads expire after 24 hours; use **Attach again** or remove expired files before sending.

## Queued messages

Queued messages appear at the end of the thread. From a queued message you can:

- **Send now**: Injects it immediately into a running turn (or moves a slash command to the front of the queue).
- **Edit**: Opens the message and its attachments in the composer without losing your existing draft. **Update** saves it; the close button above the text cancels.
- **Remove**: Cancels the queued message.

If you stop the agent or the server restarts, queued messages pause in order. Click **Send queued message** in an empty composer (or send a new message) to continue. With nothing queued, a stopped conversation offers **Resume**, which continues without a new prompt when the provider supports it. A command that was waiting for approval when the server restarted has not run. **Resume** lets the agent ask again.

## Commands and skills

Type `/` for commands or `$` for skills from the selected workstation and provider.

- Skills also appear in the `/` menu unless you disable **Settings → Chat → Show skills in slash menu**.
- Provider commands must start the message; z3code commands (like `/model`) and `$` skills work on any line.
- `/compact` reduces context usage when supported by the provider.
- `/clear` starts a fresh provider session in the same thread (earlier messages stay visible above a **New session** divider).
- After adding or changing skills, plugins, or MCP servers, run **Restart agent** from the command palette so your next message picks up the new config.
- Turn on **Settings → Appearance → Thread details → Context window** to view reported context usage. For automatic idle compaction on Claude, see [compact long conversations](./providers-claude.md#compact-long-conversations).

## Goals

With Codex, Claude, and OpenCode 2.2.5+, send `/goal <criteria>` (for example, `/goal all tests in packages/api pass`) so the agent keeps working across turns until the goal is met.

- `/goal` shows the current goal; `/goal clear` removes it.
- Codex and OpenCode support `/goal pause` and `/goal resume` (stopping pauses the goal).
- On Claude, stopping ends the current turn but keeps the goal active for your next message.
- Sending a new goal or `/goal resume` while working interrupts the current turn unless queued; `/goal clear` and `/goal pause` interrupt only when the agent is actively working on the goal.

## Context in your message

Attached context (files, terminal excerpts, and threads) appears as inline chips at your cursor. Click a chip to inspect or open its source; copy/paste and [Prompt stash](#prompt-stash) preserve chips across drafts.

- **Threads (`@`)**: Type `@` and part of a thread title to reference a thread on the same server. You can also drag threads from the sidebar onto the composer, or paste a copied thread link. The prompt carries only a reference. The agent reads the thread on demand. Dropping a thread from an unlinked workstation attaches a snapshot transcript file instead.
- **Projects (`@`)**: Type `@` and part of a project name to insert its folder path. Projects on the thread's workstation appear with their full paths, even outside the current workspace. This references the project folder without changing the thread's workspace; the agent's file access permissions still apply.
- **Models (`@`)**: Type `@` and part of a model or provider name (e.g. `@opus` or `@opus:opencode`) to reference a model in your prompt (such as for delegation) without changing the thread's model.
- **Images vs. files**: Images keep a thumbnail shelf above the composer plus optional inline chips; files live only as inline chips (deleting the last chip removes the file).

## Attached files

Select an attached file to preview it where supported. For other formats, download the attachment and open it in an app that can read it.

## Images and videos in messages

Select an image or video attachment or link to preview it.

- Right-click media to save it or copy its path/URL.

File links point to the file on the workstation, so moving or deleting the original breaks the preview. Save a copy if you need to keep it.
