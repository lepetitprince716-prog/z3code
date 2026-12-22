# Review network destinations

The z3code server connects only to itself and to hosts you gave it. Open **Settings → Network** and select a workstation to see that list, what the server has sent and what it refused.

The page covers the server process. Agent CLIs, the MCP servers they start, terminal commands, jobs and ego lite use their own network access and don't appear here. See [Privacy](../../PRIVACY.md).

## Allowed destinations

Each row is a host the server may connect to, followed by the reason it's on the list:

- **Traces endpoint**, **Metrics endpoint** or **Logs endpoint**: the host of a [diagnostic export](./telemetry-export.md) address.
- **Text generator**: the host of a [text generator](./text-generation.md) you added.
- **Linked workstation**: a workstation this server can [send tasks](./remote-access.md#send-work) to.

Select a reason to open the setting that names the host. Remove the address there to take the host off the list. The list follows saved settings without a restart.

**This server can only connect to itself** means no setting names another host.

A listed host is permitted, not contacted. The byte count at the end of the page shows whether anything was sent.

## Workstations this page can reach

This section appears after you [add a workstation](./remote-access.md). It lists the addresses the browser page may connect to, in addition to the server it was loaded from. The page loads nothing from other sites.

## Blocked connections

The server refuses a connection, UDP message or DNS lookup for any host that is neither local nor listed. **Total** counts refusals since startup. The page shows up to the 200 most recent, newest first, each with:

- the protocol and address,
- the time,
- the place in the server's code that made the attempt, when it's known.

A refusal is the guard working. If the host is one you meant to allow, check the address in the setting. The list holds the host exactly as written there, and the server doesn't follow a redirect to another host. If you don't recognize the host, report the entry with its code location. See [Security](../../SECURITY.md).

## Outgoing traffic

**Sent to other hosts since server startup** counts the bytes the server has written to allowed destinations that aren't on the same machine. Connections that are still open are included. The count starts again when the server restarts.

Select **Refresh** to read the current values. The page doesn't update by itself.

## If the page is unavailable

**You need permission to view diagnostics** appears when your connection to that workstation can't read diagnostics. Ask its owner for a connection that can, or open the page in a browser on the workstation.

To compare this page with what the operating system reports, [check the server's connections from a terminal](./network-self-check.md).
