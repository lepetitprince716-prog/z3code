# Contributing to z3code

Targets for the fork are in the [specification](docs/z3code/spec.md). Send changes to the `z3code` branch of this repository, not to the upstream project. For a security problem, use the [private reporting process](.github/SECURITY.md).

## Set up a checkout

Use the Node.js and pnpm versions pinned in [package.json](package.json). Enable the [privacy hooks](docs/operations/05_privacy-guard.md#turn-it-on-in-a-new-clone) before making your first commit. They require Python 3 and Betterleaks. Use a GitHub-provided noreply address for commits.

```sh
git config core.hooksPath .githooks
pnpm install --frozen-lockfile
pnpm exec vp run dev
```

[Development](docs/operations/00_development.md) covers isolated test data and the local replay provider. Use a scratch project and fictitious paths, identities and tokens in examples, fixtures and screenshots.

## Make one change

- Keep a pull request focused on one problem. Explain what a user sees before and after the change.
- Preserve existing databases and event history. Add a migration rather than editing an existing one.
- A removal should delete the implementation, registration, prompts, settings and tests that only served that feature. Check the [removal map](docs/z3code/removal-map.md) against the current source.
- Keep network destinations explicit. A new executable or outbound connection needs a reason and a change to the corresponding checks. Read the [network audit](docs/z3code/network-audit.md) first.
- For visible changes, check the result in a browser and update the English and Simplified Chinese strings. Include screenshots with sample data in the pull request, not the repository.

## Check and submit

Run `pnpm exec vp run check:changed` before pushing. It runs nearby tests, not every caller. For removals, also run the full suite of every affected app. See [Testing](docs/internals/15_testing.md) for browser tests and scenarios.

Use a conventional title such as `fix(web): keep a queued message when reconnecting`. Branch from `z3code` and push your branch. If the base moves, merge it into the branch rather than rewriting published history. Describe how you checked the change and any remaining limitations.

Merge your own pull request from a local clone once every check passes, including Privacy. Without write access, leave that to a maintainer. Changes to `.github/`, `tools/privacy/` or `.githooks/`, and any upstream merge, require the repository owner’s review.

The fork uses the [MIT licence](LICENSE). It does not grant rights to the [upstream branding](TRADEMARK.md).
