# Open a project with an older database

If a data directory has a legacy `state.sqlite` and no `statev2.sqlite`, z3code initializes the current database from a copy. It reads the legacy tables in that copy when importing older transcripts. The original database remains separate. A fresh installation doesn't search other applications' data directories.

## What migrates

- **Included**: Thread metadata (title, project, provider/model, modes, branch/worktree, archive/settle/snooze/pin state), user/assistant messages, timestamps, and supported attachments.
- **Not included**: Live provider sessions, old run records, checkpoints, tool activity, approvals, and proposed plan history.

## Continuing a migrated thread

Sending your first message starts a fresh provider session using the [portable handoff budget](./portable-handoffs.md). Omitted text remains saved in the thread and readable by the agent, though for long or critical threads it's worth restating key constraints or starting a fresh thread with a short summary.

## Keeping a recovery copy

Before a major server update, stop the server and back up its entire data directory (`~/.z3code` by default). Keep the copy private. It includes pairing data as well as conversations. The commands below refer to the `userdata` folder inside the backup.

If a migrated transcript is missing, inspect your backup read-only without pointing a server at it:

```sh
sqlite3 -readonly /path/to/recovery-copy/state.sqlite
```

```sql
-- List legacy threads
.headers on
.mode tabs
SELECT thread_id, title, updated_at
FROM projection_threads
ORDER BY updated_at DESC;

-- Print one transcript
SELECT role, text, created_at
FROM projection_thread_messages
WHERE thread_id = '<thread-id>'
  AND role IN ('user', 'assistant')
ORDER BY created_at, message_id;
```
