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

## Repository privacy guard

This repository is a public fork, and every commit it adds is public. What the fork adds never
holds anything that identifies a person, a machine or a network: addresses, hostnames,
home-directory paths, personal emails, account names, keys or tokens. The one exception is the
GitHub account that makes a commit: commit identities use its noreply address.

The fork keeps the full upstream history. The guard does not judge that history again; it judges
only what this fork adds on top of it.

## Turn it on in a new clone

```bash
git config core.hooksPath .githooks
```

The hooks need `python3` (standard library only) and [Betterleaks](https://github.com/betterleaks/betterleaks)
(`brew install betterleaks`, or a release binary). Without Betterleaks every commit and push is
refused: a guard that skips itself is no guard.

## What is scanned

The fork base is the upstream commit named in `tools/privacy/fork-base`. In scope are:

- lines a commit or the index adds; for a merge, only lines that are new against every parent,
  so what a merge brings in from upstream is not judged again. A line that only moved within
  its file is not an added line, unless its block of changes also holds a new line; changes no
  more than three unchanged lines apart are one block;
- the names of files and submodules the fork adds or renames;
- the message, author and committer of every commit not reachable from the fork base;
- the names of refs being pushed.

Two scanners run over that content:

1. `tools/privacy/privacy_scan.py` checks it against `tools/privacy/privacy_rules.json`
   (private and link-local addresses, home paths, emails, token shapes, tunnel and local
   hostnames, image generation metadata) and requires noreply addresses in commit identities.
   It prints the rule that fired and where, never the matched value, and fails closed: content
   it cannot read is a finding.
2. `tools/privacy/secret_scan.sh` runs Betterleaks over the same content, with values redacted
   and online validation off.

## The hooks

| Hook               | Scans                                                                              |
| ------------------ | ---------------------------------------------------------------------------------- |
| `pre-commit`       | lines the index adds, and the git identity                                         |
| `commit-msg`       | the commit message                                                                 |
| `pre-merge-commit` | what a merge git commits on its own brings in (refuses upstream merges, see below) |
| `pre-push`         | every pushed commit not reachable from the fork base                               |

After both scanners pass, each hook runs the upstream project's hook of the same name from
`.vite-hooks/` (formatting and linting through Vite+), when Vite+ is installed. Pointing
`core.hooksPath` at `.githooks` is what keeps `vp config` from installing its own dispatcher, so
do not run `vp hooks enable` in a guarded clone: it would point `core.hooksPath` back at
`.vite-hooks/_` and switch the guard off.

## CI

`.github/workflows/privacy.yml` runs on every push and pull request, on GitHub-hosted runners.
The `scan` job runs both scanners over the fork's commits, their messages and the net diff from
the fork base, with the public rules only. On a pull request the scanner, its rules, the
Betterleaks wrapper and the fork base come from the base branch, so a change cannot loosen the
rules it is judged by or move its own commits out of scope, and the pull request's own commits
are scanned once more with inline allow comments off. The workflow file itself runs as the pull
request has it, so read every change under `.github/` before merging. The `guard-tests` job runs
the guard's own tests.

A pull request cannot move the fork base: the scan fails when its `tools/privacy/fork-base` names
a different commit than the base branch's. If the base branch has moved its fork base, update the
pull request branch from the base branch. An upstream merge is not made through a pull request;
see the next section.

Turn on GitHub secret scanning with push protection for the repository as well.

## Merging upstream

The fork base has to move with every upstream merge, inside the merge commit itself, or the
merged upstream commits are judged as if the fork had written them:

```bash
git fetch upstream
git merge --no-commit upstream/main
git rev-parse upstream/main > tools/privacy/fork-base
git add tools/privacy/fork-base
git commit
```

A plain `git merge upstream/main` is refused by the `pre-merge-commit` hook, because git does not
tell that hook which commit is being merged and so cannot leave the upstream side out.

Make the merge yourself, in a clone with the hooks on, and push it to the branch directly, where
the `pre-push` hook and CI judge it by the fork base it sets. Do not push a merge that someone
else prepared: the fork base it names decides what is left unscanned. Proposed as a pull request,
the same merge fails the scan, because a pull request cannot move the fork base.

The scanner refuses a fork base that is not an ancestor of the scanned commit, or that already
contains `tools/privacy/fork-base` (a fork commit rather than an upstream one).

## Private names

The built-in rules cannot know the names that are private to you: machines, projects, people.
Put them in a rules file of the same format outside the repository, at
`~/.config/z3code/private_rules.json` or at the path in `Z3CODE_PRIVATE_RULES`. The hooks load
it when present; set `Z3CODE_REQUIRE_PRIVATE=1` to make a missing file an error. CI never sees
it, which is one more reason the local hooks have to be on.

## False positives

For the privacy scanner, add a narrow entry to `allow_literals` or `allow_patterns` in
`tools/privacy/privacy_rules.json`. For Betterleaks, add an inline `betterleaks:allow` comment on
the line and say why in the commit message. The translation catalogs under
`apps/web/src/i18n/translations/` are generated JSON and cannot carry that comment, so there the
generic key rule skips an entry id: 16 hex digits in quotes that open a line. It still reads the
texts, and every other rule reads the whole file.

A clean scan is necessary and not sufficient. Read the whole diff before you commit.
