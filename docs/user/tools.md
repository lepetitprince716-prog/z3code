# MCP servers and skills

Configure MCP servers and skills in the agent CLI that uses them. Use the CLI to sign in, change a server, or disable a skill. The app adds its own MCP server to agent sessions and leaves the CLI's configuration files unchanged.

**Settings → Tools** lists servers found in Claude, Codex and Antigravity configuration files on the selected workstation. Use the agent filter to narrow the list. A configuration entry does not guarantee that a server is running or signed in.

Type `$` in the composer to browse skills available to the selected agent in the current workspace.

## Limit servers for a Codex thread

Before sending a message, open **MCP servers** in the thread details and choose **All**, **Only** or **None**. The selection is saved for this thread. It doesn't edit the Codex configuration. [Codex](./providers-codex.md#choose-mcp-servers-before-the-first-message) explains when the change takes effect.
