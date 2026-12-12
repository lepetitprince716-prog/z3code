# Changed files and checkpoints

After a turn, the summary shows which files changed and the number of lines added or removed. Open the project in your editor or use `git diff` in the [terminal](./terminal.md) to review the patch. z3code does not include a source editor.

A checkpoint lets you restore a previous workspace state. Review any changes you made outside the thread before restoring. Checkpoints are not a replacement for commits or backups.

## Large projects

Turn on **Thin mode** for a project with a large dataset or many generated files. Checkpoints, status and `@` file search then use tracked files only. New threads default to the project's checkout so they can use local data.

Restoring a thin checkpoint leaves untracked files alone. If an agent creates a new file you want to keep under version control, add it to Git yourself or ask the agent to do so.
