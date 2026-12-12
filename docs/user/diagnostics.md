# Maintenance, power, and diagnostics

Open **Settings → Maintenance** on the workstation you want to inspect. [Sessions and jobs](./sessions.md) explains idle timeouts, memory reclamation and running with the lid closed.

## Background activity and power

Configure under **Settings → Maintenance** (per environment):

- **Background activity**: Choose **Balanced**, **Performance**, or **Battery saver**. Select **Advanced** to change when background checks pause, such as when the host is locked or a client reports low power.
- **Keep awake while agents work**: Prevents the host OS from sleeping while an agent turn is running.
- **Continue threads after restarts**: Resume supported active threads when the server starts again.

## Diagnostics view

Open **Settings → Maintenance → Diagnostics** (select an environment) to inspect:

- Live server logs and recent failures
- Trace spans and CPU/memory resource history
- Resource readings from the optional native monitor, when installed
- OpenTelemetry export to endpoints you choose. See [diagnostic export](../operations/04_observability.md).

## Inspect local trace files (`z3code trace`)

Summarize latency, rates, interrupts, and failures from the server's rotated trace files directly from the host terminal:

```sh
z3code trace summary                    # Top 25 busiest spans
z3code trace summary --since 30m        # Spans ended in the last 30 minutes
z3code trace summary --since 2h --limit 50
```

Pass `--base-dir <path>` (or set `Z3CODE_HOME`) for a non-default data directory.
