# Remote architecture

Each client connects directly to its environment over HTTP and WebSocket.

## Identity is independent of the route

- An environment keeps its ID across restarts and endpoint changes. Clones can share a repository
  identity, but work never silently crosses environments.
- [Environment ID initialization](../../apps/server/src/environment/ServerEnvironment.ts) publishes
  atomically and retains repair state so concurrent initializers choose the same winner; do not
  sweep that recovery state as temp cleanup.
- **Routes are untrusted hints.** Only the connecting client can prove reachability. Never fall back
  to loopback when a shareable endpoint is unavailable (loopback names the client's own machine).
  Verify a paired route answers as the expected environment before sending credentials,
  and never let a token paired over HTTPS downgrade to plain HTTP.

## Peer links

A [peer link](../../apps/server/src/peer/PeerLinks.ts) lets one environment's agents work in another
by signing in to the target's `/mcp` as an OAuth client. The receiving workstation lists the
session in **Sharing & access → Authorized clients** and controls its lifetime and revocation.

- **Mode ceilings always narrow.** Forwarded calls carry the calling agent's modes in
  `T3-Mode-Limit`, which the receiving `/mcp` can only intersect downward with the link's approved
  access.
- **Non-full-access links are fenced by `linkOrigin`.** Threads launched by a peer link (and their
  derived forks, subagents, and spawned threads) carry an immutable `linkOrigin` stamp enforced in
  shared access rules ([`mcp/linkOrigin.ts`](../../apps/server/src/mcp/linkOrigin.ts)). Below full
  access, linked work can mutate only threads with the same origin, cannot touch projects, settings,
  scheduled tasks, or further links, and skips project setup scripts and worktree layout commands
  (in a project that declares a layout, a worktree launch or handoff for such a thread fails;
  restoring a missing folder brings back plain checkouts). Full-access links are not fenced because
  their agents already run as the receiving OS user. Being unfenced only answers who asked: a
  layout command still runs only with a person's approval of its text, and for an agent only from
  a thread in Full access, both checked in
  [`TaskFolders`](../../apps/server/src/workspace/TaskFolders.ts) at every run.
- **Namespace idempotency keys.** All callers on the linking side share one session on the receiving
  side, so idempotency keys must be hashed with the caller's namespace before forwarding.

## Browser pairing and agent links

The browser catalog and the server's workstation links have different owners. Adding a browser
connection does not by itself let an agent dispatch work. A task link has its own key, session
and access limit. Revoking one connection does not revoke the other.

A browser that lacks Web Crypto cannot pair another workstation. Use a loopback or HTTPS page.
A direct HTTP connection can authenticate requests but cannot keep their contents private.
The page's connection policy and the server's outbound policy each need the configured destination
for their side of the connection. Neither should grant access to the entire subnet.

See [Remote access](../user/remote-access.md) for the pairing and revocation steps.

## Access and process ownership are separate

- A private-network address is an endpoint for normal pairing; auth remains the environment's responsibility.
- Remote servers outlive client releases. Clients negotiate features via advertised capabilities
  rather than assuming version parity.
