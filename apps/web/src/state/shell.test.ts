import {
  AVAILABLE_CONNECTION_STATE,
  ConnectionTransientError,
  type SupervisorConnectionState,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentCatalogState } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentShellState } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId } from "@t3tools/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it, onTestFinished } from "vite-plus/test";

import {
  catalogState,
  LOCAL_ENVIRONMENT as LOCAL,
  shellState,
} from "../../test/fixtures/environmentShells";
import { environmentCatalog } from "../connection/catalog";
import {
  allEnvironmentShellsBootstrappedAtom,
  createAllEnvironmentProjectSnapshotsReadyAtom,
  environmentShell,
} from "./shell";

const REMOTE = EnvironmentId.make("remote");

function makeHarness() {
  const catalog = Atom.make<EnvironmentCatalogState>({ isReady: false, entries: new Map() });
  const shells = Atom.family((_environmentId: EnvironmentId) =>
    Atom.make<EnvironmentShellState>(shellState("empty")),
  );
  const ready = createAllEnvironmentProjectSnapshotsReadyAtom({
    catalogValueAtom: catalog,
    shellStateValueAtom: shells,
  });
  const registry = AtomRegistry.make();
  return { catalog, shells, ready, registry };
}

describe("project snapshot readiness", () => {
  it("waits for primary discovery even if a persisted remote is already live", () => {
    const { catalog, shells, ready, registry } = makeHarness();
    registry.set(catalog, catalogState([REMOTE]));
    registry.set(shells(REMOTE), shellState("live"));
    expect(registry.get(ready)).toBe(false);

    registry.set(catalog, catalogState([LOCAL, REMOTE]));
    expect(registry.get(ready)).toBe(false);
    registry.set(shells(LOCAL), shellState("live"));
    expect(registry.get(ready)).toBe(true);
    registry.dispose();
  });

  it("waits for live snapshots through offline startup and reconnect", () => {
    const { catalog, shells, ready, registry } = makeHarness();
    registry.set(catalog, catalogState([LOCAL, REMOTE]));
    registry.set(shells(LOCAL), shellState("live"));
    expect(registry.get(ready)).toBe(false);

    registry.set(shells(REMOTE), shellState("cached"));
    expect(registry.get(ready)).toBe(false);
    registry.set(shells(REMOTE), shellState("synchronizing"));
    expect(registry.get(ready)).toBe(false);
    registry.set(shells(REMOTE), shellState("live"));
    expect(registry.get(ready)).toBe(true);

    registry.set(shells(REMOTE), shellState("cached"));
    expect(registry.get(ready)).toBe(false);
    registry.set(shells(REMOTE), shellState("live"));
    expect(registry.get(ready)).toBe(true);
    registry.dispose();
  });
});

describe("all environment shells bootstrapped", () => {
  const connectionState = (
    phase: SupervisorConnectionState["phase"],
  ): SupervisorConnectionState => ({
    ...AVAILABLE_CONNECTION_STATE,
    desired: true,
    phase,
  });

  function bootstrapped(
    catalog: EnvironmentCatalogState,
    connections: Partial<Record<EnvironmentId, SupervisorConnectionState>> = {},
    live: readonly EnvironmentId[] = [],
  ): boolean {
    const registry = AtomRegistry.make({
      initialValues: [
        [environmentCatalog.catalogAtom, AsyncResult.success(catalog)],
        ...[...catalog.entries.keys()].flatMap((environmentId) => [
          [
            environmentCatalog.stateAtom(environmentId),
            AsyncResult.success(connections[environmentId] ?? AVAILABLE_CONNECTION_STATE),
          ] as const,
          [
            environmentShell.stateValueAtom(environmentId),
            shellState(live.includes(environmentId) ? "live" : "empty"),
          ] as const,
        ]),
      ],
    });
    try {
      return registry.get(allEnvironmentShellsBootstrappedAtom);
    } finally {
      registry.dispose();
    }
  }

  it("waits for the catalog, primary discovery and each environment's first connection state", () => {
    expect(bootstrapped({ isReady: false, entries: new Map() })).toBe(false);
    expect(bootstrapped(catalogState([REMOTE]), {}, [REMOTE])).toBe(false);
    expect(bootstrapped(catalogState([LOCAL, REMOTE]), {}, [LOCAL])).toBe(false);
    expect(
      bootstrapped(catalogState([LOCAL, REMOTE]), { [REMOTE]: connectionState("connecting") }, [
        LOCAL,
      ]),
    ).toBe(false);
    expect(
      bootstrapped(catalogState([LOCAL, REMOTE]), { [REMOTE]: connectionState("offline") }, [
        LOCAL,
      ]),
    ).toBe(true);
  });

  it("does not take the answer back each time an unreachable environment is retried", () => {
    const remote = environmentCatalog.stateAtom(REMOTE);
    const registry = AtomRegistry.make({
      initialValues: [
        [environmentCatalog.catalogAtom, AsyncResult.success(catalogState([LOCAL, REMOTE]))],
        [environmentShell.stateValueAtom(LOCAL), shellState("live")],
        [environmentShell.stateValueAtom(REMOTE), shellState("empty")],
      ],
    });
    onTestFinished(() => registry.dispose());
    onTestFinished(registry.mount(allEnvironmentShellsBootstrappedAtom));
    const lastFailure = new ConnectionTransientError({
      reason: "endpoint-unavailable",
      detail: "The workstation did not answer.",
    });
    const publish = (
      phase: SupervisorConnectionState["phase"],
      attempt: number,
      failure: SupervisorConnectionState["lastFailure"] = lastFailure,
    ) => {
      registry
        .ensureNode(remote)
        .setInitialValue(
          AsyncResult.success({ ...connectionState(phase), attempt, lastFailure: failure }),
        );
      registry.refresh(allEnvironmentShellsBootstrappedAtom);
      return registry.get(allEnvironmentShellsBootstrappedAtom);
    };

    expect(publish("connecting", 1, null)).toBe(false);
    expect(publish("backoff", 1)).toBe(false);
    expect(publish("connecting", 2)).toBe(false);
    expect(publish("backoff", 2)).toBe(false);
    expect(publish("connecting", 3)).toBe(false);
    expect(publish("backoff", 3)).toBe(true);
    expect(publish("connecting", 4)).toBe(true);
    // Returning to the page starts the attempts over.
    expect(publish("connecting", 1)).toBe(true);
    expect(publish("backoff", 1)).toBe(true);
    // It answered at last, so its projects are on their way.
    expect(publish("connected", 2, null)).toBe(false);
  });
});
