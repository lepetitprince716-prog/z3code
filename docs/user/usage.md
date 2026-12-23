# Usage and limits

See what is left of your subscription limits, and how much each agent, model and project used on the workstations you connected.

- **Open Usage**: Click **Usage** in the sidebar or press `mod+u` outside the terminal.
- **Shortcuts**: `R` (turns), `T` (tokens), `C` (estimated cost), `L` (go to the limits), `mod+Shift+1/2/3/4` (24 hours, 7, 30 or 90 days), `Esc` (back).

## Read the page

1. **Limits left** stand at the top, one bar for each limit. Select a row to see the account, its plan and how fast you are using it.
2. **Turns, tokens and estimated cost** cover the chosen period. Select one to see it in the chart and the lists.
3. **The chart** has one bar for each day, or each hour of the last 24. Point at a bar for its figures, or focus the chart and use the arrow keys. Select an agent above the chart to leave it out, and again to bring it back.
4. **By model** and **By project** rank what used the most. In the cost and token views, select a model to see its tokens, price and cache use.
5. **Details** has the exact figures as a table.

With several workstations connected, choose which ones to include next to the page title. A figure that no agent reported is left out. It does not count as zero. When none of them is connected any more, the last figures stay. A note above them says for each workstation whether its use is included or missing, with **Reconnect** beside it.

## Where the figures come from

- **Turns** and **By project** come from the turns z3code ran. This needs no extra permission. A workstation on an older version adds to the totals and the chart, but not to the lists by agent, model and project.
- **Estimated cost** and exact **tokens** come from the records that Codex, Claude Code, OpenCode, Antigravity, Pi and other supported agents keep on the workstation. They include use outside z3code. z3code reads them only for agents you allow: select **Estimated cost** to answer, or change the answer in **Settings → Providers → Usage access**. Without them, the page shows the tokens agents reported during their turns.
- **Cost** is an estimate at API prices, not your subscription bill. The line under the chart names the date of the price table that ships with the app. In a model's details, **Other** is cost its provider reported without a split.
- **Retention**: Servers keep scanned usage history for **92 days** by default (preserving Claude history after Claude's 30-day cleanup). Change `usageHistoryRetentionDays` in `<z3code-home>/userdata/settings.json` (e.g. `365` or `"unlimited"`; views show up to 90 days).
- **Custom data directories**: Honors `CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `PI_CODING_AGENT_DIR` / `PI_CODING_AGENT_SESSION_DIR`, `OPENCODE_DATA_DIR`, `ANTIGRAVITY_DATA_DIR`. Use absolute or `~/` paths. Set `Z3CODE_HOST_ID` to pin a container's host identity.
- **Exclusions**: Codex and Claude Code 2.0.63+ text-generation runs (thread titles) are not included.

## Speed and cache

Each answer shows how long it took and its time to first token. Select them to see its input and output tokens, cache reads and writes, cache hit rate and output speed. **Thread details → Tokens and speed** sums the figures for the thread.

- **Time to first token** ends at the first text, tool call or question, so the time you take to answer a question is not in it. A wait under 50 ms is too short to measure and isn't shown.
- **Output speed** runs from the turn's first output to its last, so tool runs inside a turn lower it.
- **Time to first token** is left out when an agent delivers its whole answer at once.
- **Cache hit rate** is cache-read tokens divided by all input tokens, cache writes included. Turns from agents that do not report cache reads are left out of it.
- **Network** use by an agent's processes is left out where the system does not report it per process.

## Model prices

- **Set a price**: Select **Estimated cost**, then **Model prices** under the chart, or **Set price** in the details of a model without one. Enter USD per million input, output and cache tokens. Set **Map to** to count a preview or alias model as another model.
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

Limits come from live Codex and Claude sessions. A limit may be absent until a session reports it. No separate quota request goes to the provider. Several accounts of one agent are pooled, with each account listed below the pool.

- **In chat**: Run `/usage-limits` in the composer to view the current model's limits without running the agent, or enable **Settings → Appearance → Thread details → Usage limits**. Drag the grip at an item's left edge to move it on the thread details card.
