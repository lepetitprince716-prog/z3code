# Maintenance, power, and diagnostics

Open **Settings → Maintenance** on the workstation you want to inspect. [Sessions and jobs](./sessions.md) explains idle timeouts, memory reclamation and running with the lid closed.

## Background activity and power

Configure under **Settings → Maintenance** (per workstation):

- **Policy**: Choose **Balanced**, **Performance**, or **Battery saver**. Select **Custom** to change when background checks pause, such as when the host is locked or a client reports low power.
- **Keep awake while agents work**: Prevents the host OS from sleeping while an agent turn is running.
- **Continue threads after restarts**: Resume supported active threads when the server starts again.

## Diagnostics view

Open **Settings → Maintenance → Diagnostics** and choose a workstation.

The first line says whether everything works. When something needs you, such as a full disk or an agent that cannot start, each problem is listed with what to do. When the server's log cannot be read, the line says so, because failures may then be missing. **Copy report** puts the readings on this page on the clipboard, without conversation titles or addresses, for a bug report. While the workstation is not connected, the page says why and offers **Reconnect**.

Below it:

- **CPU, memory and processes** of the workstation
- **Running processes**, each with its conversation. **Stop** ends a process. Stopping the agent itself ends its current work and keeps the conversation; your next message starts the agent again.
- **Recent failures**, grouped by cause. Open one to read the full error. **Open logs folder** opens the server's logs in your editor.

**Technical details** holds everything else and loads only when you open it: [OpenTelemetry export](./telemetry-export.md), the resource monitor, and the trace log with its slowest and most common spans.

The resource monitor is optional. Without it you still see all of the above. With it you also see CPU use for each process, terminal processes, and up to an hour of history.

## Inspect local trace files (`z3code trace`)

Summarize latency, rates, interrupts, and failures from the server's rotated trace files directly from the host terminal:

```sh
z3code trace summary                    # Top 25 busiest spans
z3code trace summary --since 30m        # Spans ended in the last 30 minutes
z3code trace summary --since 2h --limit 50
```

Pass `--base-dir <path>` (or set `Z3CODE_HOME`) for a non-default data directory.
