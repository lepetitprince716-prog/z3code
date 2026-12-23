# Remote access

Open the server in a browser while your agents run on the workstation. The host must stay awake and running while you work.

## Add a workstation to z3connect

1. Start the other server with `z3code serve --lan` on a trusted network. By default, the server accepts connections only from its own workstation.
2. On that workstation, open **Settings → Sharing & access** and select **Create link**. **Standard** gives the other device the access you have, except editing instruction files. It can also let other devices in or shut them out. **Read only** lets it look without changing anything. You can also run `z3code pair`.
3. On the workstation you want to work from, open **Settings → Workstations → Add workstation**. Paste the link and choose a name. The address in the link must be reachable from your browser.
4. Leave **Send tasks from here** checked to let agents on this workstation propose work for the other one. Uncheck it if you only want to browse and manage its threads yourself.

z3connect connects directly. It needs no account or relay. The browser stores a non-exportable key for each paired workstation. Open the main page over HTTPS or on a loopback address so the browser can use its cryptography APIs.

A plain HTTP connection does not encrypt messages, files or handoff notes. Use an encrypted private network or put HTTPS in front of the server when other people can see traffic on the network.

## Send work

A task link is one-way. Both workstations must allow links. If you can change settings on both, z3connect can enable them when you pair. If only the browser pairing succeeds, check link permissions and add a task link in **Workstations**.

Open a thread's menu and choose **Send to workstation…**. Choose a project and write a brief. Leave the provider and model blank to use the target's defaults. A **dispatch** returns a result to this thread. A **handoff** leaves the work on the other workstation. Neither transfers the full conversation or copies files. Share paths and Git references so the other agent can find the work.

An agent's proposed dispatch stays in the sending thread as a draft. You can edit it, discard it or select **Dispatch**. To send proposals automatically, turn on **Dispatch without asking** for a specific workstation or for all linked workstations. The target still enforces the narrower of the link's access and the calling agent's permissions.

The card shows updates from the receiving thread. Pair the browser with both workstations to open that thread directly. If one workstation goes offline, the others keep working. z3connect reconnects automatically and resumes following open dispatches.

If the receiving agent asks a question, the sending agent is told, usually within a minute, and can answer it or ask you. Approvals always wait for you on the receiving workstation.

## Disconnect or revoke access

- Switch a workstation off to keep its saved connection and cached threads.
- Remove it to end the browser pairing and clear the local cache. If the workstation is offline, revoke the session there when it comes back.
- Use **Forget** on a task link to stop new dispatches in that direction without ending the browser pairing. Remove both the pairing and the link to disconnect completely.
- On the receiving workstation, open **Settings → Sharing & access → Authorized devices** to revoke a session.

See [Outside agents](./outside-agents.md) for MCP connections.
