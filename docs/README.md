# z3code documentation

Start with [installation](./user/install.md) and [your first project](./user/welcome-page.md). The [user guide](./user/README.md) covers the CLI, providers and workspace settings.

- [Connect workstations](./user/remote-access.md) and [send a task to another machine](./user/tasks.md).
- [Compare instruction files](./user/instructions.md) and [choose tools](./user/tools.md).
- [Run long jobs](./user/sessions.md) and [inspect usage](./user/usage.md).
- [Use an external browser](./user/ego-lite.md) or [connect an outside agent](./user/outside-agents.md).

## Development

Read the [contribution guide](../CONTRIBUTING.md), the [development runbook](./operations/00_development.md) and the [privacy guard guide](./operations/05_privacy-guard.md). For data handling and access, see [Privacy](../PRIVACY.md) and [Security](../SECURITY.md).

## Architecture and constraints

- [Glossary](./internals/00_glossary.md), [architecture](./internals/01_architecture.md) and [Effect services](./internals/02_effect-services.md)
- [Providers](./internals/03_providers.md) and [choosing how to add one](./internals/03_providers.md#choose-the-integration-shape)
- [Environment authentication](./internals/04_environment-auth.md), [direct connections](./internals/05_remote.md), [relay compatibility](./internals/06_t3-connect.md) and [connection runtime](./internals/09_connection-runtime.md)
- [Web UI](./internals/10_web-ui.md) and [translation](./internals/14_i18n.md)
- [Testing](./internals/15_testing.md), [performance checks](./internals/16_performance-regressions.md), [observability](./operations/04_observability.md) and [scripts](./internals/17_scripts.md)

The [specification](./z3code/spec.md) describes the scope of the fork. See the [network audit](./z3code/network-audit.md) for outbound traffic and the [removal map](./z3code/removal-map.md) for compatibility constraints.
