# Check the server's connections from a terminal

[Settings → Network](./network.md) is the server's own account of what it connects to. On macOS and Linux you can ask the operating system for the same information with `lsof`.

## List the sockets

Run these on the workstation, with the server running:

```sh
pid="$(jq .pid "${Z3CODE_HOME:-$HOME/.z3code}/userdata/server-runtime.json")"
ps -p "$pid" -o command=   # Confirm this is your z3code server.
lsof -nP -i -a -p "$pid"
```

If you started the server with `--base-dir`, read `userdata/server-runtime.json` in that directory instead. `-n` and `-P` print addresses and ports as numbers, so `lsof` makes no lookups of its own.

## Read the result

A server with no browser connected and no linked workstation holds one socket, the port it listens on:

```text
COMMAND  PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME
z3code  4242 you    23u  IPv4   1569      0t0  TCP 127.0.0.1:3737 (LISTEN)
```

- `127.0.0.1` before the port means only this machine can connect. After `z3code serve --lan` the line starts with `*`, and other machines can reach it. See [remote access](./remote-access.md).
- A line such as `127.0.0.1:3737->127.0.0.1:52100 (ESTABLISHED)` is a browser tab or a command on this machine talking to the server.
- A line that ends at another address is the server connecting out. Every such address should belong to a host under **Allowed destinations** in Settings → Network: a workstation you linked, a diagnostic collector or a text generator.

`lsof` shows the moment you run it. A short request can finish between two runs, so repeat the command or compare with the byte count and the list of **Blocked connections** in Settings → Network, which cover the whole time since startup.

## What this doesn't cover

The command lists one process. Agent CLIs, the MCP servers they start, terminal commands, jobs and ego lite are separate processes with their own network access. Expand **Agent processes** in a thread to see its processes, then run the same `lsof` command with one of their process IDs.

To watch a whole machine or to block traffic, use your operating system's firewall or a network monitor. z3code's destination list applies only to the server.
