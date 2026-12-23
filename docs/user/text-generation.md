# Text generation models

Thread titles come from the first message, on the workstation. To generate them instead, turn on **Generate thread titles** in **Settings → Threads** and choose the text generation model. You can override the setting for a project.

A dedicated **text generator** can write titles without starting a coding agent for each request.

Without one, Codex, Claude Code, Pi or Antigravity writes the title in a short run, one at a time, that cannot change files and starts none of your MCP servers, hooks or account connectors, including those a plugin brings. Claude Code and Pi also leave out your skills. OpenCode and ACP agents always start with your MCP servers and plugins, so they are not offered for titles; neither is Antigravity while its profile has global hooks, MCP servers or plugins, nor Claude Code on a workstation where an administrator manages its MCP servers.

## Add a text generator

Open **Settings → Providers → Text generators → Add generator** and enter your OpenAI-compatible API's base URL. If the API requires a key, set it in the server environment and enter only the variable name, such as `OPENAI_API_KEY`. The endpoint is configured per workstation, so `localhost` refers to that workstation's server.

Click **Test** beside a model picker to verify the key works, or **Show models** to refresh the catalog. Disabling or removing a generator falls back to the workstation's default text generation model.

## Translate thinking

A text generator chosen as the text generation model can also translate thinking blocks into the interface language, English or Simplified Chinese. Turn it on in **Settings → Threads → Thinking translation**:

- **On request**: an expanded thinking block shows **Translate**. When more paragraphs arrive, **Translate new text** adds them.
- **On request and while streaming**: a thinking block that streams while you watch translates each paragraph as soon as it is complete.

Only the thinking text shown in the chat is sent, one paragraph per request, and a coding agent is never started for it. A paragraph that was already translated is served from the server's memory until it restarts. **Show original** switches back.
