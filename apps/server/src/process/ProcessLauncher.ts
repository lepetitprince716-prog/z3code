import * as NodeChildProcessSpawner from "@effect/platform-node-shared/NodeChildProcessSpawner";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as RcRef from "effect/RcRef";
import * as Ref from "effect/Ref";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as NonBlockingSpawner from "./NonBlockingSpawner.ts";

/**
 * Exposes the active Linux process-launcher helper PID so callers such as port discovery can
 * recognize direct children spawned through the helper instead of directly from the server.
 */
export class ProcessLauncher extends Context.Reference<{
  readonly currentPid: Effect.Effect<number | undefined>;
}>("t3/process/ProcessLauncher", {
  defaultValue: () => ({ currentPid: Effect.undefined }),
}) {}

// On Linux, libuv forks the whole server for every spawn and blocks the event loop while the
// kernel copies its page tables, so concurrent commands share a small launcher instead.
const make = Effect.fn("ProcessLauncher.make")(function* () {
  const native = yield* ChildProcessSpawner.ChildProcessSpawner;
  if ((yield* HostProcess.Platform) !== "linux") {
    return Context.make(ChildProcessSpawner.ChildProcessSpawner, native).pipe(
      Context.add(ProcessLauncher, { currentPid: Effect.undefined }),
    );
  }

  const helper = NodeChildProcessSpawner.layerProxyProcess({
    executable: yield* HostProcess.ExecutablePath,
    env: {
      ...(yield* HostProcess.Environment),
      ELECTRON_RUN_AS_NODE: "1",
      NODE_OPTIONS: undefined,
      // `node --watch` children would report their imports over the helper's IPC channel.
      WATCH_REPORT_DEPENDENCIES: undefined,
    },
  });
  // The trampoline keeps a hung cwd or PATH entry from stalling the helper, and with it every command.
  // Fresh: the server has already built this layer around the forking spawner.
  const launched = Layer.fresh(NonBlockingSpawner.layer).pipe(Layer.provideMerge(helper));
  const active = yield* Ref.make<NodeChildProcessSpawner.ProxyProcess["Service"] | undefined>(
    undefined,
  );
  const launcher = yield* RcRef.make({
    // A git operation often runs several short commands back to back.
    idleTimeToLive: "1 second",
    acquire: Effect.gen(function* () {
      const context = yield* Layer.build(launched);
      const proxy = Context.get(context, NodeChildProcessSpawner.ProxyProcess);
      yield* Effect.acquireRelease(Ref.set(active, proxy), () =>
        Ref.update(active, (current) => (current === proxy ? undefined : current)),
      );
      return Context.get(context, ChildProcessSpawner.ChildProcessSpawner);
    }).pipe(
      Effect.catch((error) =>
        Effect.as(
          Effect.logWarning("The process launcher did not start; commands fork the server.", error),
          native,
        ),
      ),
    ),
  });
  // Borrow for the command's scope. Reading the PID must never start a launcher.
  const spawner = ChildProcessSpawner.make((command) =>
    Effect.flatMap(RcRef.get(launcher), (service) => service.spawn(command)),
  );
  return Context.make(ChildProcessSpawner.ChildProcessSpawner, spawner).pipe(
    Context.add(ProcessLauncher, {
      currentPid: Effect.flatMap(Ref.get(active), (proxy) =>
        proxy ? Effect.map(proxy.currentPid, Option.getOrUndefined) : Effect.undefined,
      ),
    }),
  );
});

/**
 * The server's one spawner: memoized, so every build site shares a single launcher. The provided
 * spawner stays the fallback when the launcher cannot start.
 */
export const layerServer = Layer.effectContext(make()).pipe(
  Layer.provide(NonBlockingSpawner.layer),
);
