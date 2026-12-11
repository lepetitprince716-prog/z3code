# Text generation models

T3 Code uses an LLM for lightweight background text tasks: thread titles, commit messages, and PR titles/descriptions. Configure the default in **Settings → Threads → Text generation model** (overridable separately in **Settings → Source control & issues**).

By default, a coding agent handles these tasks by starting a session per request. Adding a dedicated **text generator** API is usually much faster and cheaper.

## Add a text generator

Open **Settings → Providers → Text generators → Add generator** and enter your OpenAI-compatible API's base URL. If the API requires a key, enter it or choose a reference from [Secrets](./secrets.md). The endpoint is configured per environment, so `localhost` refers to that environment's server.

Click **Test** beside a model picker to verify the key works, or **Show models** to refresh the catalog. Disabling or removing a generator falls back to the environment's default text generation model.

## Limitations

- **Review guides** always require a coding agent (Codex or Claude), not a text generator—choose one under **Settings → Source control & issues → Review guide model**.
- A [managed policy](./managed-policy.md) that restricts providers also disables text generators.
