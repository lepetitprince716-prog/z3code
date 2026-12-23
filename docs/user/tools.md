# MCP servers and skills

Configure MCP servers and skills in the agent CLI that uses them. Use the CLI to sign in, change a server, or disable a skill. The app adds its own MCP server to agent sessions and leaves the CLI's configuration files unchanged.

**Settings → Tools** lists servers found in Claude, Codex and Antigravity configuration files on the selected workstation. Choose a project or checkout to include its `.mcp.json` and `.codex/config.toml`. Use the agent filter to narrow the list. A configuration entry does not guarantee that a server is running or signed in. A paired device needs permission to manage providers to see the list.

Type `$` in the composer to browse skills available to the selected agent in the current workspace. To see where a project skill comes from, open **Settings → Tools** for that checkout. Some agents report skills only after you start a session.

## Limit servers for a Codex thread

Before sending a message, open **MCP servers** in the thread details and choose **All**, **Only** or **None**. The selection is saved for this thread. It doesn't edit the Codex configuration. [Codex](./providers-codex.md#choose-mcp-servers-before-the-first-message) explains when the change takes effect.
