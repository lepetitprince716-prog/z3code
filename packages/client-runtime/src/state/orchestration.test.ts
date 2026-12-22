import { EnvironmentId, ThreadId, WS_METHODS } from "@t3tools/contracts";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { HttpClient } from "effect/http";
import { Atom, AtomRegistry } from "effect/reactivity";

import {
  AVAILABLE_CONNECTION_STATE,
  PrimaryConnectionTarget,
  type PreparedConnection,
  type SupervisorConnectionState,
} from "../connection/model.ts";
import * as EnvironmentRegistry from "../connection/registry.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import type { RpcSession } from "../rpc/session.ts";
import type { EnvironmentThreadStructure } from "./models.ts";
import { createOrchestrationEnvironmentAtoms } from "./orchestration.ts";

const TARGET = new PrimaryConnectionTarget({
  environmentId: EnvironmentId.make("process-environment"),
  label: "Process environment",
  httpBaseUrl: "https://environment.example.test",
  wsBaseUrl: "wss://environment.example.test",
});
const THREAD_ID = ThreadId.make("busy-thread");

const withTurns = (...statuses: ReadonlyArray<"running" | "completed">) =>
  ({
    environmentId: TARGET.environmentId,
    projection: {
      providerSessions: [{ status: "ready" }],
      providerTurns: statuses.map((status, index) => ({ id: `turn-${index}`, status })),
    },
  }) as unknown as EnvironmentThreadStructure;

it.effect("asks for an agent's processes again when a turn starts, not only when it ends", () =>
  Effect.gen(function* () {
    let working = false;
    const session = {
      client: {
        [WS_METHODS.sessionProcesses]: () =>
          Effect.sync(() => ({
            threadId: THREAD_ID,
            state: working ? "active" : "warm",
            processes: [],
          })),
      },
    } as unknown as RpcSession;
    const supervisor = EnvironmentSupervisor.EnvironmentSupervisor.of({
      target: TARGET,
      state: yield* SubscriptionRef.make<SupervisorConnectionState>({
        ...AVAILABLE_CONNECTION_STATE,
        phase: "connected",
      }),
      session: yield* SubscriptionRef.make(Option.some(session)),
      prepared: yield* SubscriptionRef.make(Option.none<PreparedConnection>()),
      connect: Effect.void,
      disconnect: Effect.void,
      retryNow: Effect.void,
    });
    const runtime = Atom.runtime(
      Layer.merge(
        Layer.succeed(
          EnvironmentRegistry.EnvironmentRegistry,
          EnvironmentRegistry.EnvironmentRegistry.of({
            run: (_environmentId: EnvironmentId, effect: Effect.Effect<unknown>) =>
              Effect.provideService(
                effect,
                EnvironmentSupervisor.EnvironmentSupervisor,
                supervisor,
              ),
            followStream: (
              _environmentId: EnvironmentId,
              stream: Stream.Stream<unknown, never, EnvironmentSupervisor.EnvironmentSupervisor>,
            ) =>
              Stream.provideService(
                stream,
                EnvironmentSupervisor.EnvironmentSupervisor,
                supervisor,
              ),
          } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]),
        ),
        Layer.succeed(HttpClient.HttpClient, {} as HttpClient.HttpClient),
      ),
    );
    const structure = Atom.make(withTurns("completed")).pipe(Atom.keepAlive);
    const { threadProcesses } = createOrchestrationEnvironmentAtoms(runtime, {
      threadStructure: () => structure,
    });
    const registry = AtomRegistry.make();
    yield* Effect.addFinalizer(() => Effect.sync(() => registry.dispose()));
    const processes = threadProcesses({
      environmentId: TARGET.environmentId,
      input: { threadId: THREAD_ID },
    });
    registry.mount(processes);
    const state = AtomRegistry.getResult(registry, processes, { suspendOnWaiting: true }).pipe(
      Effect.map((usage) => usage.state),
    );
    expect(yield* state).toBe("warm");

    working = true;
    registry.set(structure, withTurns("completed", "running"));
    expect(yield* state).toBe("active");

    working = false;
    registry.set(structure, withTurns("completed", "completed"));
    expect(yield* state).toBe("warm");
  }),
);
