# Working with threads

Use a separate thread for each task. Choose **New worktree** when a task needs its own Git branch and working directory; threads sharing a checkout share its branch, so z3code blocks branch switches while one is running.

## Start a thread

- **New thread** opens the project picker when you have multiple open projects (unless the sidebar is filtered to one project). `Shift`-click to start in the current project. To reuse an existing worktree, choose **New thread on** its branch from a thread's menu.
- **Defaults**: New threads inherit your last model and mode unless the project sets its own model default.

### Start without a project

Threads don't require a project. Pick **No project** (or press `mod+alt+n`) to start a scratch thread in `~/.z3code/scratch/<date>-<slug>-<id>`.

- Deleting a scratch thread leaves its folder on disk.
- Git branch and worktree controls are hidden (and scratch threads are unavailable if your z3code data directory itself is inside a Git repo).
- Choose **Turn into project** from the thread menu to promote the folder into a real project in place, then run `git init` in its folder if needed.

### Start in the background and multi-model runs

- **Background start**: Press `Cmd+Enter` (macOS) or `Ctrl+Enter` (Windows/Linux) in a new thread to submit it and immediately open another draft with the same workspace mode and base branch.
- **Send and go to next**: Press the same shortcut in an existing idle thread to send and open the next thread in the list. After the last thread, it opens a new thread. If your send shortcut already requires `Cmd/Ctrl+Enter`, add `Shift`.
- **Same prompt, multiple models** (Git projects): `Shift`-click models in a new thread's model picker to select several. Sending starts a separate thread and worktree for each model.

## Move a thread on the same workstation

Choose **Move to project…** from an idle thread's menu or the command palette. The thread keeps its conversation and link. The next message runs in the destination project folder. Files stay in the folder where you left them.

If a turn fails, the conversation says why. **Retry** sends the same message again with its files, and **Details** shows the provider's own error text.

If a turn fails because its workspace folder is missing, z3code pauses sending and shows recovery options at the end of the conversation. If you restore the folder yourself, use **Check again** to re-enable sending.

- **Change project folder** opens the folder picker on the thread's workstation. Threads that use the project folder pick up the new path. For a thread in a missing worktree, **Choose folder** changes that thread's workspace.
- **Continue without project** moves only this thread to an empty folder managed by z3code. Use **Move to project…** when you want to attach it to a project again.

## See which thread needs you

Each row shows the thread's title, then its project, with the thread's state or the time of its last activity at the end. Orange appears only where a thread waits for you: **Needs approval**, **Needs an answer** or **Plan ready**. A dot in the text color marks a finished turn you have not opened. A pulsing dot with a running time marks a thread at work. **Failed** stays until a retry succeeds or you settle the thread.

The orange count at the top of the sidebar is the number of requests that wait for you, one for each thread. A subagent's approval, or one from a task on another workstation, counts as its own and not again for its parent. The count stays next to the sidebar button while the sidebar is hidden, and the browser tab's icon shows the same number. Press `mod+shift+y` to open the next waiting thread.

## Answer from one place

Click the count, or press `mod+shift+k`, to open **Your turn**: every request that waits for you, the oldest first. Approve or decline a command or a file change, or answer a question, without leaving the thread you're in. **Read the plan** opens a thread whose plan waits. Click a title to open its thread.

- An answered request stays in its place as one line until you open the list again, so a second click never reaches another request.
- A request you or someone else answered on another device turns into the same line.
- When a workstation is offline, or your connection can't answer there, the request says so and has no buttons.
- After the last answer the list closes by itself, unless you're still using it.

In Chrome and Edge on a computer, **Pop out** puts the list in a small window that stays above other apps. Close that window to return to the list in the page. For the keys, see [Keybindings](keybindings.md#answer-what-waits-for-you).

## What each row shows

Choose what each row shows in **Settings → Appearance → Sidebar thread rows**. With more than one workstation connected, rows also name the workstation.

## Sidebar layout and organization

- **Resize or hide**: Drag the sidebar's right edge past its minimum width to hide it; hover the left window edge and click or drag the handle to bring it back.
- **Drop files onto a thread**: Drag files from your computer onto any thread row to open it and attach them to its composer.
- **Pin and reorder**: Pin a thread from its menu or drag threads between **Pinned**, **Active**, and **Settled** (or drag out of **Snoozed** to wake). **Settled** is hidden while it is empty and appears when you drag a thread. Custom order syncs across devices.
- **Thread menu**: Right-click a thread, or press and hold it on a touch screen. Less common actions are under **More**.
- **Select several**: `mod`-click threads, or `Shift`-click for a range. A bar at the foot of the list shows how many are selected and holds their actions. Press `Esc` to clear the selection.
- **Show some projects**: Pick a project from the folder button next to search. Its name stays above the list until you clear it with **×**.
- **Keyboard**: `Tab` reaches the list once. Move with the arrow keys, open with `Enter`, rename with `F2`, open the menu with `Shift+F10`, and press the right arrow key to reach a row's own buttons.
- **Undo**: Unpinning, settling, snoozing, archiving, or discarding a draft offers **Undo** below the list for 5 seconds (`mod+z`). On a phone, archiving the open thread leads back to the list.
- **Titles**: Choose **Regenerate title** from a thread's menu, or customize title style in **Settings → Threads → Text generation → Thread title instructions** (global or per-project).

### Working section (beta)

Running threads keep their place in the list. To gather them instead, turn on **Settings → General → Working section** (per device). Unpinned threads that are actively running or waiting on subagents or monitors then move to a **Working** section below Active, and return to the top of Active when they finish, fail, or need input. Threads in a group (beta) stay with their group in Active or Pinned.

Drag a thread in **Active** to change its position. When a thread returns from **Working**, it goes to the top of **Active**. The other threads keep their order.

### Thread groups (beta)

Enable **Settings → Labs → Thread groups** for each workstation. A group keeps threads with a shared goal together in the sidebar. Its threads can be in different projects and on different workstations.

- **Add threads**: Open **Add to group** in a thread's menu and pick a group, or choose **New group…** to name one. Select several threads first to add them together. **Remove from group** takes a thread out.
- **Start a thread in a group**: Choose **New thread in group** in the group's **⋯** menu. It opens a draft that joins the group when you send it. When the group's threads are in more than one project or on more than one workstation, pick where the thread starts. The draft is separate from the project's normal new-thread draft.
- **Drag**: In **Pinned** and **Active**, drop a thread on a group's heading or between its threads to add it. Drag a thread out of the group to remove it. Drag the heading to move the whole group.
- **Threads an agent starts**: When a thread starts another thread, the new thread joins its group. If the first thread has no group, both join a new group named after it. This also applies to a thread started on a linked workstation when both workstations have the setting on. A fork joins the group of the thread you forked, and a thread with no group joins a new group with its first fork. Subagents, side chats, delegated tasks, and workflow steps do not join groups, and a thread one of them starts gets no new group. A thread you take out of a group stays out. If you take the first thread out, the next thread it starts joins a new group with it.
- **Ask an agent**: Agents can read each thread's group and add or remove threads, on this workstation and on linked workstations. Ask one to organize your threads, or schedule a task that keeps them organized.
- **What each row shows**: Only the details that differ between the group's threads: workstation, model, or project. Details that all threads share are left out.
- **Act on the group**: Right-click the group's heading or open its **⋯** menu. It renames or ungroups the group's threads. Pin, settle, un-settle, snooze, and wake act on the threads under that heading. **Unpin group** in **Pinned** unpins every pinned thread in the group, also threads in other projects and snoozed threads. Snoozed threads stay snoozed. A group with threads in more than one section has a heading in each. Each thread still has its own menu and hover controls. **Settled** lists a large group one page at a time: a count such as **10+** means more of the group's settled threads are below **Show more**.
- **Order**: A group stays in place while its threads run, ask for input, or finish, also with the **Working** section on. The first thread in the group lists first, and new threads join below the others. Snoozed and settled threads stay in their sections.

While the setting is off for a workstation, its threads list as normal threads on every device, and its agents cannot see or change groups. The threads keep their groups, which show again when you turn the setting on. A group with threads on several workstations shows only the threads from workstations that have it on.

### Group threads by project (beta)

Enable **Settings → Labs → Group the sidebar by project** to group active threads into collapsible project folders. Pinned threads stay above; Snoozed and Settled stay below. The heading of a closed folder or group shows the most urgent state inside it. In this mode, the Working section and active thread reordering are disabled (dragging a thread onto the composer still works).

## Settle, snooze, and archive

| Action      | When to use          | Effect                                                                                                                                         |
| ----------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Settle**  | Task is done for now | Moves to **Settled**; stays searchable; any new message reactivates it. Closes idle terminals (and stops scripts with `stopOnSettle: true`).   |
| **Snooze**  | Defer until later    | Hides until wake time (thread keeps working in the background). Wakes early on approvals, questions, errors, or new messages.                  |
| **Archive** | Out of the way       | Leaves sidebar and search; lives in **Settings → Archive**. Refuses new messages (including from agents and scheduled tasks) until unarchived. |

> Tip: If a scheduled task targets a thread, settle it instead of archiving. Archiving causes scheduled runs to fail.

### Settlement rules and hooks

- **Automatic settlement**: By default, workstations settle threads after 7 days of inactivity (even while your apps are closed). Active work, pending questions/approvals, and waited-on background work block auto-settlement. Configure rules in **Settings → Threads** (per workstation or **All workstations**).
- **Per-thread override**: Open a thread's menu → **Auto-settle behavior → Never** to exempt a single thread.
- **Drag-to-settle**: Press and drag down/up from a thread's **Settle**, **Un-settle**, or **Wake** button to act on a contiguous range (`Esc` cancels).
- **Offline settle/snooze**: Queues locally (**Pending** / **Waiting to sync**) and syncs on reconnect; remote changes take precedence if the thread changed in the meantime.
- **Worktree cleanup on settle**: Enable **Run in the thread's worktree when the thread settles** on a project script (or `"runOnSettle": true` in `z3code.json`), e.g. `cargo clean`, to reclaim disk space automatically in worktree threads.

### Snooze options

Customize presets in **Settings → Threads → Snooze options** (durations like `3 hours` or times like `9:00 PM tomorrow`), or pick **Snooze → Custom…** for an exact date/time or duration. **Snooze → Indefinitely** keeps a thread snoozed until you wake it (it still wakes early on approvals, questions, errors, or new messages). Choose **Wake thread** to bring a thread back early.

## Find and reference work

- **Command palette** (`Cmd/Ctrl+K`): Opens on your most recent threads and what each one waits for. Typing searches threads across connected workstations by title, branch, project, and message contents (use `"exact phrase"` for exact matches).
- **Copy reference**: Copies a thread link that pastes into a composer as a thread chip. Use **Thread ID** for scripts and the `z3code` CLI.

## Usage limits, subagents, and thread details

- **Usage limits**: When a provider hits a rate/usage limit (**Limit reached**), press **Resume** in an empty composer after reset (or send a message). If the provider reports a reset time, choose **Resume at reset** or **Snooze until reset** or enable defaults in **Settings → Threads** (**Resume after usage limits** / **Snooze until limits reset**).
- **Subagents**: Follow delegated work from the conversation card, **Thread relations**, or the right panel's **Subagents** tab (which opens automatically when **Open the subagents panel automatically** is on, stays closed for the same subagents after dismissal until a new subagent starts, and can always be opened manually). Stopping a parent thread also stops its delegated subagents. Subagents started internally by the provider are read-only; message the parent thread instead.
- **Running dev servers**: The thread details card lists local servers started by the thread's terminals or Claude agent with their ports. Click one to open it in your browser, or **Stop** to end it (macOS/Linux only).
- **Customize thread details**: Right-click the thread details card or open **Settings → Appearance → Thread details** to show/hide rows.

## Open a thread beside the one you are in

Subagents and side chats open as a tab in the right panel by default so your main thread stays visible. A [handoff card](./remote-access.md#send-work) can open a thread on another workstation when you've paired with it.

- Hold `Cmd`/`Ctrl` while clicking (or middle-click) to open in the main view instead.
- Change the default in **Settings → Chat → Open subagents and side chats in**.
- From a right-panel tab, choose **Open in main view** to promote it.

## Side chats

Ask a quick side question about a thread without polluting its history. A side chat starts with the parent thread's context, folder, model, and permissions while the parent keeps working.

- **Start**: Send `/side <question>` or `/btw <question>`, or choose **Side chat** from the right panel's **+** menu.
- **Ask about a passage**: Select text in an agent message and click **Ask in side chat**. A new side chat opens with the selection quoted in its composer. Nothing is sent until you send it, and the parent thread's draft stays as it is. The action shows once the thread's worktree is set up, and needs a server that supports side chats.
- **Find later**: Listed under **Side chats** in thread details; hidden from the main sidebar.
- **Bring results back**: Click **Add to chat** in the side chat, or `@`-mention its title in the parent composer (not readable by external OpenCode servers).
- **Lifecycle**: Closing an unused side chat deletes it. Deleting or archiving the parent thread deletes or archives its side chats.
