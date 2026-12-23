# Command line

The examples use `z3code` for the [built command](./install.md). Run commands on the workstation whose projects you want to manage.

## Run a server

- `z3code` opens the browser. `z3code serve` prints pairing details and stays in the foreground.
- `z3code pair --label "Work browser"` creates a one-time link for another browser. The default lifetime is five minutes.
- `z3code auth pairing --help` and `z3code auth session --help` show how to manage links and active sessions.
- `z3code environment name` shows the workstation name. `z3code environment list` checks the workstations linked for [dispatch](./remote-access.md#send-work).

If you run multiple servers, give each a separate `--base-dir` and `--port`. Specify the matching base directory for client commands.

## Start a thread from a script

Start the server first. From a project directory:

```sh
z3code project add .
id=$(z3code thread start --title "Test failures" . "Explain why the tests are failing")
z3code thread show "$id"
z3code thread send "$id" "Suggest a fix without changing files" --wait
```

The project only needs to be added once. Without `--wait`, `thread start` prints the thread ID. Sending a message to a busy thread queues it for the next turn.

Use `--provider` with `--model` to override the project default, or `--worktree <branch>` to run in a separate checkout. Pass `-` instead of the message to read it from standard input. Use `--wait --json` for a machine-readable result. A failed run exits with status 1. A run waiting for your input exits with status 2.

Run `z3code thread start --help` for output schemas and model options, or `z3code --help` for the full command list.
