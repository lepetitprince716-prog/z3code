# Security

Report vulnerabilities privately as described in the [security policy](.github/SECURITY.md). Include the revision, connection type, permissions granted and a small example using disposable data. Leave out pairing links, tokens, real transcripts and private hostnames.

## What we defend against

Use this section to decide how careful a change has to be.

In order of importance:

1. Nothing leaves the machine unless the user pointed it there. The [network guarantee](docs/z3code/spec.md#the-network-guarantee) has the details.
2. A client that isn't paired gets nothing beyond the public descriptor. A paired one gets what its grant says and no more.
3. A thread, link or outside agent below Full access never gains more than its own mode.
4. Tokens, keys and pairing links stay out of logs, socket URLs, read models and this repository.

Treat these as hostile: anyone who can reach the port without a grant, other sites open in the same browser, and content that an agent reads or writes. Such content is shown as data. It never loads anything from another host, runs scripts in the app's origin or approves its own commands.

We don't defend against:

- the owner, a client with terminal access, or an agent in Full access, which is the default. Each can already do what the operating system user can;
- other programs running as that user;
- an agent in Full access that follows instructions it read in a repository or on a page. The agent's CLI and its permission mode are the protection there;
- what agent CLIs, `git` and terminal commands send over the network themselves;
- a paired client that slows the server down.

Don't add a prompt, sandbox or extra check for something on that second list. It costs the owner time and stops nobody.

## A workstation runs as its owner

The server runs agents and terminals as the operating system user who started it. A client with terminal access can run commands as that user. A client that can start a full-access agent can ask it to do the same. Pair only clients you trust with that authority.

The in-app permission picker controls how an agent handles approval requests. It does not isolate a workstation from programs the owner starts. Review project scripts, hooks and custom worktree commands before using an unfamiliar project.

## Pairing and revocation

Keep the default loopback listener unless another machine needs to connect. A pairing link is a one-time credential. Anyone who can reach the server and redeem an unused link can get its grant. Share it privately and revoke unused links in **Settings → Workstations**.

A standard pairing grants broad access. To share a narrower view, pass the exact scopes to `z3code pair`. For example:

```sh
z3code pair --scope orchestration:read --label "Conversation viewer"
```

Passing `--scope` replaces the defaults. Repeat it for each additional permission. Reading conversations can itself reveal private information. Managing instruction files requires a separate `instructions:manage` grant. An agent can act on those files in later sessions.

Use **Settings → Sharing & access → Authorized clients** on the receiving workstation to revoke access. Removing a browser connection and forgetting an agent task link are separate operations. Revocation prevents future access. It cannot recall data a client has already read.

## Direct connections

z3connect has no relay. The browser pairs with each workstation and a sending server has a separate grant for each task link. A key-bound session requires a proof from the client key as well as the token. A task link cannot turn its MCP grant into a terminal session.

Plain HTTP does not protect the contents of a request, a page or a response in transit. Use HTTPS or an encrypted private network when the path isn't trusted. Use loopback or HTTPS for the main page so the browser can create keys for pairing other workstations.

## What access is intended?

- The public environment descriptor lets a client identify the workstation before pairing. It is not a list of projects or conversations.
- An authorized browser can call the operations its session grants. Permission checks belong on the server, including for file access, streamed updates and WebSocket connections.
- An [outside MCP client](docs/user/outside-agents.md) has its own approval and access ceiling. A tool running in a thread also has a thread identity and that thread's permissions.
- A workstation link authorizes work in one direction. A proposal that still needs approval must stay on the sender until the user dispatches it.
- Administering a Mac's lid setting requires a local client and macOS authorization. A remote maintainer cannot use that switch.

When reporting an access problem, distinguish the original grant from the authority the client actually obtained. A revoked client reading a new message or a read-only client starting work crosses a boundary. A full-access terminal reading files available to its operating system user is expected.

See [environment authentication](docs/internals/04_environment-auth.md), [direct routes and links](docs/internals/05_remote.md) and [network privacy](PRIVACY.md).
