# Welcome page

Use the Welcome page to check a provider or import projects and conversations. You can open the app without an agent.

- Reopen it anytime from **Settings → About → Welcome page → Open**.
- To import more projects later, open **Settings → Projects → Import projects and their threads**. It scans the workstation shown there and opens the full project list; pick another workstation in Settings to import from it.

## Agents

Install and sign in to a [provider CLI](./README.md#agents) on the workstation. Select **Check now** to check it. Open **Details** to adjust the settings for an agent, or **Add more agents** to choose a local ACP command.

The button at the bottom of the page is the next step. While no agent is ready it is **Check now**, with **Start without an agent** beside it to enter the app immediately. Once an agent is ready it becomes **Start**.

## Projects and conversation import

z3code scans directories used by Claude Code, Codex, and Pi (turn on Pi under **Add more agents** to include Pi sessions).

- Git repositories active in the last 30 days with at least three conversations are pre-selected (excluding already-added projects, Codex scratch directories, and `Downloads`). Use **Review all** to customize the selection.
- Conversations active in the last 30 days are imported so you can continue them in z3code.

### Import limits

Conversation import is best-effort:

- Keeps the first user prompt and the most recent visible user/assistant messages (up to 200 messages total), omitting tool activity and attachments.
- Skips malformed/empty sessions, files over 4 GiB, sessions over 32 MiB of kept text/metadata, or sessions with over 100,000 records.
- Each import pass reads up to 100 conversations and 4 GiB per project. Reopen the Welcome page and select the project in **Review all** to continue importing a larger batch; already-imported conversations are skipped.
