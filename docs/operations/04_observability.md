# Observability

Server observability has three outputs: pretty stdout logs (not persisted locally), a local NDJSON trace file (always on), and optional OTLP export (traces, metrics, logs).

## Local traces and event-loop stalls

Default trace paths (`server.trace.ndjson`):

- Production / explicit `--home-dir` / `Z3CODE_HOME`: `<home>/userdata/logs/server.trace.ndjson`
- Linked worktree dev run: `<worktree>/.z3code/userdata/logs/server.trace.ndjson`
- Non-worktree dev run: `~/.z3code/dev/logs/server.trace.ndjson`

Summarize counts, rates, and latency percentiles offline (even while a server is stalled or stopped):

```sh
z3code trace summary --since 30m --limit 40
# Set Z3CODE_TRACE_FILE=/path/to/server.trace.ndjson for dev or copied traces
```

Logs emitted inside an active span (`Effect.log*`) attach as span events unless a logs endpoint is configured (which exports all log records directly to avoid duplicates).

Event-loop stalls (>2 s) write `server.eventLoop.stall` spans and append to `event-loop-stalls.ndjson` beside the trace file. SQLite spans carry `db.connection` (`writer`/`reader`) and `db.lock_wait_ms` (queue wait off the event loop; subtract it before blaming query speed). Metrics live only in-process unless OTLP export is enabled.

At trace level Info or above (the default), with timing enabled, the local server file samples routine spans: SQLite and spans marked with `routineSpan` from `@t3tools/shared/observability` (high-volume lookups and sweeps). A routine span that succeeds in under 10 ms without events is kept only when its own span ID ends in `00` (about one in 256). The key is per span, not per trace or parent, because background fibers share the server's boot trace and recurring ticks reuse one parent span. Counts and averages for these spans in the local file and Settings → Diagnostics are therefore a biased sample. `Z3CODE_TRACE_MIN_LEVEL=Debug` keeps everything. This sampling does not apply to OTLP export.

## Configure an OTLP receiver

Use a receiver you control. In **Settings → Maintenance → Diagnostics → OpenTelemetry export**, enter its HTTP endpoints for traces, metrics and logs. With Grafana LGTM the paths are `/v1/traces`, `/v1/metrics` and `/v1/logs` on the receiver's HTTP port. Leave unwanted signals blank. Save and restart the server.

## OTLP configuration and kill switches

- **Endpoints:** only the saved settings. `OTEL_EXPORTER_OTLP_*`, `OTEL_{TRACES,METRICS,LOGS}_EXPORTER`, `Z3CODE_OTLP_{TRACES,METRICS,LOGS}_URL` and `Z3CODE_OTLP_HEADERS` are ignored, and the programs the server starts still inherit them. `Z3CODE_OTLP_PROTOCOL` (`http/json` default) and `Z3CODE_OTLP_EXPORT_INTERVAL_MS` set how the saved endpoints are sent to.
- **Service names:** `z3code-server` and `z3code-web`. To distinguish server installations, set `OTEL_RESOURCE_ATTRIBUTES`, for example `deployment.environment.name=staging`.
- **Kill switches:** `Z3CODE_OTEL_SDK_DISABLED` (outranks `OTEL_SDK_DISABLED`, accepts standard boolean spellings; `OTEL_SDK_DISABLED` only accepts `true`) disables all OTLP export on the server while keeping local traces and stdout intact. To stop a single signal, clear its endpoint in settings.
- **Trace tuning:** `Z3CODE_TRACE_FILE`, `Z3CODE_TRACE_MAX_BYTES`, `Z3CODE_TRACE_MAX_FILES`, `Z3CODE_TRACE_MIN_LEVEL`, `Z3CODE_TRACE_TIMING_ENABLED`.
- **Instrumentation rules:** Trace operation boundaries via `Effect.fn("Service.operation")` (see [Effect services](../internals/02_effect-services.md)). Put high-cardinality IDs/paths on span attributes, never on metric labels.

## Heap snapshots

On macOS and Linux, send `SIGUSR2` to the server PID from `server-runtime.json` (in the server's state dir beside `logs/`) to write `<logsDir>/server-<pid>-<timestamp>.heapsnapshot` for Chrome DevTools Memory tab:

```sh
pid="$(jq .pid "${Z3CODE_HOME:-$HOME/.z3code}/userdata/server-runtime.json")"
ps -p "$pid" -o command=   # Verify this is the intended z3code server before sending the signal.
kill -USR2 "$pid"
```

- Writing pauses the server (up to a minute+ on large heaps) and needs roughly as much free RAM as the heap. Send once, and avoid on a swapping host.
- Snapshots contain tokens, secrets, and thread content. Never share them publicly, and delete them manually when finished.
