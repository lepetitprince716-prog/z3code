# Server footprint

The first measurements used Node 26.14.0 and a fresh data directory for each launch.
They are medians of five launches. The Linux build used the same web assets as the macOS build.

| Machine | Time to ready | Idle RSS | Build size |
| --- | ---: | ---: | ---: |
| macOS, arm64 | 1,670 ms | 361,216 KiB | 157,944,029 bytes |
| Linux, arm64 | 2,574 ms | 304,632 KiB | 157,944,029 bytes |

Run `vp run build` followed by `vp run report:footprint` to measure a checkout.
The report is JSON. Startup runs from spawning the server until it prints its ready message.
Five seconds later the check reads the server's resident memory and fails if the server has
any child processes. No agent, client or background job is running. Build size counts the files
in `apps/server/dist`, including the web client and source maps, once each.

To check a change, build a reference checkout with the same Node version, then run:

```sh
vp run report:footprint --reference ../reference
```

CI uses the original reference build with one change: the Linux command launcher starts on
demand. Earlier Linux builds could keep a helper running even when the server was idle.

The check compares builds on the same machine, not against the numbers from another machine
in the table. It runs eight pairs by default, reversing the order after each pair. A rise of more
than 10% in median startup time, median idle memory or build size fails the check. The report
includes the individual samples so you can spot changes in machine load.
