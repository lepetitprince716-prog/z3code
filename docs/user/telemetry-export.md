# Export diagnostics to your own collector

z3code can send its traces, metrics and logs to an OpenTelemetry (OTLP) receiver you run. Export is off until you enter an address. To read traces without a receiver, use [`z3code trace`](./diagnostics.md#inspect-local-trace-files-z3code-trace).

Logs and traces can contain project information, such as paths and identifiers. Use a receiver you control.

## Set the endpoints

1. Open **Settings → Maintenance → Diagnostics**, choose the workstation to export from and open **Technical details**.
2. Under **OpenTelemetry export**, enter an HTTP or HTTPS address in **Traces endpoint**, **Metrics endpoint** or **Logs endpoint**. Leave a field empty to keep that signal off. Most receivers use the paths `/v1/traces`, `/v1/metrics` and `/v1/logs`, for example `http://localhost:4318/v1/traces`.
3. Select **Save**, then restart the server. Until you restart, **Current** under a field shows what the running server still uses.

Exports carry the service names `z3code-server` and `z3code-web`. The web app's traces pass through the server, so the browser doesn't contact the receiver.

Saving an address adds its host to **Allowed destinations** in [Settings → Network](./network.md). The server ignores the standard `OTEL_EXPORTER_OTLP_*` environment variables, so an address inherited from your shell is never used.

## Pass a key

An address can't contain a user name, a password or a key. If your receiver expects a key in the query string, write the name of an environment variable instead:

```text
https://collector.example.com/v1/traces?api_key=$OTLP_KEY
```

Start the server with that variable set. The server reads it each time it sends. If the variable is missing, sends fail.

## Test an endpoint

Select **Test** next to a saved address. The server posts an empty export to it and shows the result beside the field:

| Status                | Meaning                                                                 |
| --------------------- | ----------------------------------------------------------------------- |
| **Connected**         | The receiver accepted the request. The time is the round trip.          |
| **Rejected · HTTP …** | The receiver answered with an error status. Check the path and the key. |
| **Timed out**         | No answer within 5 seconds.                                             |
| **Unreachable**       | The connection failed. Check the host, the port and that it is running. |
| **Not checked**       | The address changed since the last test. Save it, then select **Test**. |
| **Off**               | The field is empty.                                                     |

A test uses the saved address, so you can run it before restarting. The server doesn't follow redirects.

## Stop exporting

Clear the field, select **Save** and restart the server. To run once without any export and keep your settings, start the server with `Z3CODE_OTEL_SDK_DISABLED=true`. Local trace files are written either way.

## If the controls are disabled

**This connection lacks permission to change settings** means your connection to that workstation can't edit its settings. Change them in a browser on the workstation, or ask its owner for a connection that can.

For protocols, export intervals, trace files and heap snapshots, see [Observability](../operations/04_observability.md).
