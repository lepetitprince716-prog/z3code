# Compare instructions across agents and workstations

Open **Settings → Instructions**. Choose the workstation and project. Check which files reach each agent before editing a shared file: a project rule can affect several tools through a parent directory, import or fallback file.

- Use a shared file for project rules such as how to run a test.
- Keep a tool's writing style in its own file. Review the warning if a style rule would also reach other tools.
- Put workstation-specific details in the **workstation note**. Agents on that workstation receive the note in addition to the project rules. It stays local when you copy file changes to other workstations. The limit is 512 UTF-8 bytes.

## Check what a session loaded

Select an agent to review its expected load order. Where the CLI reports loaded files, compare that list with the last session. A missing report means the CLI hasn't supplied a list. It doesn't mean the files were ignored.

For Pi, `SYSTEM.md` and `APPEND_SYSTEM.md` are separate. A trusted project's `.pi/APPEND_SYSTEM.md` replaces the file of the same name in your agent directory, not your user-level `SYSTEM.md`. Choose **All projects** to compare the user files. Pi reads context files such as `AGENTS.md` regardless of project trust.

The skills and MCP lists help you compare installations. Configure those in each [agent CLI](./tools.md), not by copying credentials into an instruction file.

## Save an edit

Edit a file and review the difference. **Save** changes the file on that workstation. You can undo the last write. If the file changed while it was open, reload it and reapply your changes.

For a shared change, review each workstation's difference before saving to all. An offline workstation keeps its own version. When it reconnects, compare the two versions and apply the update if it still belongs there.

If the controls are unavailable on a paired workstation, ask its owner for a connection with permission to manage instructions. A normal pairing does not automatically grant that permission.
