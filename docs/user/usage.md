# Usage and limits

Track token usage, cache hit rates, estimated API-equivalent costs, and session-reported subscription limits across all connected environments.

- **Open Usage**: Click **Usage** in the sidebar or press `mod+u` outside the terminal.
- **Quick shortcuts**: `R` (Turns), `C` (Cost), `T` (Tokens), `L` (Limits), `mod+Shift+1/2/3/4` (24h / 7d / 30d / 90d), `Esc` (back).

## Understand your usage

Usage aggregates history across Codex, Claude Code, OpenCode, Antigravity, and Pi from your selected environments. Estimates reflect API-equivalent rates (not your subscription bill); **Premium** shows Fast/Ultrafast surcharge, and **Other** shows unsplit provider-reported costs.

- **Usage access**: z3code reads an agent's local history only for agents you have turned on and allowed. The first time you open Usage, it asks which agents to include; change your answer per agent in **Settings → Providers → Usage access**.
- **Retention**: Servers keep scanned usage history for **92 days** by default (preserving Claude history after Claude's 30-day cleanup). Change `usageHistoryRetentionDays` in `<z3code-home>/userdata/settings.json` (e.g. `365` or `"unlimited"`; views show up to 90 days).
- **Custom data directories**: Honors `CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `PI_CODING_AGENT_DIR` / `PI_CODING_AGENT_SESSION_DIR`, `OPENCODE_DATA_DIR`, `ANTIGRAVITY_DATA_DIR`. Use absolute or `~/` paths. Set `Z3CODE_HOST_ID` to pin a container's host identity.
- **Exclusions**: Codex and Claude Code 2.0.63+ text-generation runs (thread titles) are not included.

## Turn meters

**Usage → Turns** shows daily totals from turns recorded in the selected workstations. This view doesn't read the CLIs' conversation files. A dash means the agent didn't report a value.

Each answer shows how long it took and its time to first token. Select them to see its input and output tokens, cache reads and writes, cache hit rate and output speed. **Thread details → Tokens and speed** sums the figures for the thread.

- **Time to first token** ends at the first text, tool call or question, so the time you take to answer a question is not in it. A wait under 50 ms is too short to measure and isn't shown.
- **Output speed** runs from the turn's first output to its last, so tool runs inside a turn lower it.
- **Cache hit rate** is cache-read tokens divided by all input tokens, cache writes included. Turns from agents that do not report cache reads are left out of it.
- **Network** use by an agent's processes is left out where the system does not report it per process.
- **Cost estimates** name the date of the price table that ships with the app.

## Custom model prices and filtering

- **Custom prices & model mapping**: Open the environment dropdown on **Usage → Model prices** (or click **Set price** on an unpriced model) to set USD per million input/output/cache tokens, or set **Map to** to merge a preview/alias model ID into a target model's totals.
- **Filter models**: Add `usageModelFilter` to `<z3code-home>/userdata/settings.json` (applied before **Map to**):

```json
{
  "usageModelFilter": {
    "include": [{ "provider": "claude", "model": "orbit-1" }, { "model": "orbit-2" }],
    "exclude": [{ "model": "drift-9" }]
  }
}
```

## Subscription limits

**Usage → Limits** displays rate limits reported by live Codex and Claude sessions. A limit may be absent until a session reports it. No separate quota request goes to the provider.

- **In chat**: Run `/usage-limits` in the composer to view the current model's snapshot without running the agent, or enable **Settings → Appearance → Thread details → Usage limits**. Drag the grip at an item's left edge to move it on the thread details card.
