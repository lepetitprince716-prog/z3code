# Privacy

## What stays on the workstation

z3code stores conversations, attachments, settings, logs and connection keys under
`~/.z3code` by default. A browser can cache data from workstations you pair with it.
Keep the server directory and its backups private. Removing a browser pairing does
not erase the original conversations on the workstation.

Sign in to agents and their MCP servers with the corresponding CLI. z3code uses
that CLI's configuration. When you enable history-based usage reports or import
conversations, it reads the local history you select. The **Turns** view uses
measurements recorded by z3code itself.

## What can leave

The server listens on loopback by default. The app has no hosted account, product
analytics or automatic update check. Open **Settings → Network** to review allowed
destinations. A destination being listed does not mean a request has been sent.

- A paired browser connects directly to each workstation you add. A separate
  task link lets one server send work to another. Review the brief, references
  and notes before sending a [handoff](docs/user/remote-access.md).
- Generated titles can send conversation text to the text generator you choose.
  Thinking translation sends the visible paragraphs to that endpoint. Both
  features are optional. See [text generation](docs/user/text-generation.md).
- Diagnostic export sends data to the collector you configure. Logs and traces
  can contain project information. See [observability](docs/operations/04_observability.md).

Agent CLIs, MCP servers they start, terminal commands, jobs and ego lite use their
own network access. The server's destination list is not a firewall for those
programs. See [Security](SECURITY.md) for the access a paired client can have.

## Contributing

This repository is public. Before your first commit, turn on the hooks that check it for personal data
and secrets. The [privacy guard guide](docs/operations/05_privacy-guard.md) covers setup,
[merging upstream](docs/operations/05_privacy-guard.md#merging-upstream) and
[false positives](docs/operations/05_privacy-guard.md#false-positives).
