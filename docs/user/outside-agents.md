# Outside agents

An MCP client running outside z3code can connect to the workstation's `/mcp` endpoint. This is separate from [the MCP servers an agent starts](./tools.md).

## Connect a client

1. Use a workstation address the client can reach. For a saved workstation, choose **Copy MCP URL** in **Settings → Workstations**.
2. Add the URL as an HTTP MCP server in your client and start its OAuth sign-in.
3. On the workstation's approval page, check the client and requested access. Choose read-only access to inspect projects and threads, or grant the access needed to run work.
4. Revoke the connection in **Settings → Sharing & access → Authorized devices** when you no longer need it.

A client with permission to start threads can run work on this workstation. Grant only the access you intend. For scripts on the workstation itself, use the [command line](./cli.md#start-a-thread-from-a-script).

## Use the tools

Call `orchestrator_capabilities` to see what is available. Name a project or thread explicitly. Use `thread_launch` to start work and `thread_wait` or `thread_read` to follow it. Operations that need a parent thread, such as `delegate_task`, require an agent running inside z3code.
