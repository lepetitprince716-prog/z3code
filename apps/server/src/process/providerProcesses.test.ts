// @effect-diagnostics nodeBuiltinImport:off -- real processes stand in for servers and CLIs.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, expect, it } from "@effect/vitest";
import * as AcpSessionRuntime from "@t3tools/provider-acp/server/AcpSessionRuntime";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as TestClock from "effect/testing/TestClock";

import * as ServerConfig from "../config.ts";
import * as ProcessLauncher from "./ProcessLauncher.ts";
import * as ProviderProcesses from "./providerProcesses.ts";

// Real child processes stand in for servers and CLIs; only PIDs captured at spawn are signalled.
const ownedProcess = Effect.gen(function* () {
  const ready = yield* Deferred.make<void>();
  const exited = yield* Deferred.make<void>();
  const child = yield* Effect.acquireRelease(
    Effect.sync(() => {
      const child = NodeChildProcess.spawn(
        process.execPath,
        ["-e", 'process.stdin.resume(); process.send("ready");'],
        { stdio: ["pipe", "ignore", "ignore", "ipc"] },
      );
      child.once("message", () => Deferred.doneUnsafe(ready, Effect.void));
      child.once("error", (error) => Deferred.doneUnsafe(ready, Effect.die(error)));
      child.once("exit", () => Deferred.doneUnsafe(exited, Effect.void));
      return child;
    }),
    (child) =>
      Effect.sync(() => child.kill("SIGKILL")).pipe(Effect.andThen(Deferred.await(exited))),
  );
  yield* Deferred.await(ready);
  const pid = child.pid;
  assert(pid !== undefined);
  const controller = AcpSessionRuntime.makePosixProcessTreeController("linux");
  const identity = controller.identity(pid);
  assert(identity !== undefined);
  const boot = NodeFS.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  return {
    pid,
    startTime: `${boot}:${identity.startTime}`,
    pgid: identity.pgid,
    running: () => {
      const observed = controller.identity(pid);
      return observed !== undefined && !AcpSessionRuntime.posixProcessIsZombie(observed);
    },
    stop: Effect.sync(() => child.kill("SIGKILL")).pipe(Effect.andThen(Deferred.await(exited))),
  };
});

describe.runIf(HostProcess.Platform.defaultValue() === "linux")("ProviderProcesses", () => {
  it.live("reaps only recorded CLIs of dead servers before startup completes", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const directory = NodePath.join(config.stateDir, "provider-processes");
      NodeFS.mkdirSync(directory, { recursive: true });
      type Identity = { readonly pid: number; readonly startTime: string; readonly pgid: number };
      const record = (owner: Identity, processes: ReadonlyArray<Identity>) => {
        const instanceId = NodeCrypto.randomUUID();
        NodeFS.writeFileSync(
          NodePath.join(directory, `${instanceId}.json`),
          JSON.stringify({
            version: 1,
            instanceId,
            hostname: NodeOS.hostname(),
            stateDir: config.stateDir,
            owner: { pid: owner.pid, startTime: owner.startTime },
            processes: processes.map(({ pid, startTime, pgid }) => ({ pid, startTime, pgid })),
          }),
        );
      };
      const reused = (identity: Identity) => ({
        ...identity,
        startTime: identity.startTime.replace(/:\d+$/, ":1"),
      });
      const deadOwner = yield* ownedProcess;
      const liveOwner = yield* ownedProcess;
      const reusedOwner = yield* ownedProcess;
      const liveProvider = yield* ownedProcess;
      const reusedProvider = yield* ownedProcess;
      const detached = yield* ownedProcess;
      const orphan = yield* ownedProcess;
      const orphanOfReusedOwner = yield* ownedProcess;
      const unrecorded = yield* ownedProcess;
      record(liveOwner, [liveProvider]);
      record(deadOwner, [reused(reusedProvider)]);
      record(deadOwner, [{ ...detached, pgid: detached.pgid + 1 }]);
      record(deadOwner, [orphan]);
      record(reused(reusedOwner), [orphanOfReusedOwner]);
      yield* deadOwner.stop;

      yield* Layer.build(ProviderProcesses.layer);

      expect({
        detached: detached.running(),
        orphan: orphan.running(),
        orphanOfReusedOwner: orphanOfReusedOwner.running(),
        liveProvider: liveProvider.running(),
        reusedProvider: reusedProvider.running(),
        reusedOwner: reusedOwner.running(),
        unrecorded: unrecorded.running(),
      }).toEqual({
        detached: true,
        orphan: false,
        orphanOfReusedOwner: false,
        liveProvider: true,
        reusedProvider: true,
        reusedOwner: true,
        unrecorded: true,
      });
    }).pipe(
      Effect.scoped,
      Effect.provideService(HostProcess.Platform, "linux"),
      Effect.provide(
        ServerConfig.layerTest(process.cwd(), { prefix: "t3-restart-ownership-" }).pipe(
          Layer.provideMerge(NodeServices.layer),
        ),
      ),
    ),
  );

  it.effect("shares the launcher for a burst of commands and releases it when idle", () =>
    Effect.gen(function* () {
      const launcher = yield* ProcessLauncher.ProcessLauncher;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const start = spawner.spawn(
        ChildProcess.make(process.execPath, ["-e", "process.stdin.resume()"], {
          stdin: { stream: "pipe", endOnDone: false },
        }),
      );
      expect(yield* launcher.currentPid).toBeUndefined();
      const tree = AcpSessionRuntime.makePosixProcessTreeController("linux");
      for (let round = 0; round < 2; round++) {
        const helper = yield* Effect.scoped(
          Effect.gen(function* () {
            const first = yield* start;
            const pid = yield* launcher.currentPid;
            assert(pid !== undefined);
            expect(tree.identity(first.pid)?.ppid).toBe(pid);
            yield* Effect.scoped(
              Effect.gen(function* () {
                const second = yield* start;
                expect(tree.identity(second.pid)?.ppid).toBe(pid);
              }),
            );
            expect(yield* launcher.currentPid).toBe(pid);
            return pid;
          }),
        );
        expect(yield* launcher.currentPid).toBe(helper);
        yield* TestClock.adjust("2 seconds");
        expect(yield* launcher.currentPid).toBeUndefined();
      }
    }).pipe(Effect.provide(ProcessLauncher.layerServer.pipe(Layer.provide(NodeServices.layer)))),
  );

  it.live("registers providers spawned through the server's ProcessLauncher", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const directory = NodePath.join(config.stateDir, "provider-processes");
      const recordedPids = () =>
        NodeFS.readdirSync(directory)
          .filter((file) => file.endsWith(".json"))
          .flatMap(
            (file) =>
              (
                JSON.parse(NodeFS.readFileSync(NodePath.join(directory, file), "utf8")) as {
                  readonly processes: ReadonlyArray<{ readonly pid: number }>;
                }
              ).processes,
          )
          .map((entry) => entry.pid);

      const context = yield* Layer.build(ProviderProcesses.layer);
      const register = Context.get(context, ProviderProcesses.ProviderProcesses).register;
      assert(register !== undefined);

      const hosted = yield* spawner.spawn(
        ChildProcess.make(process.execPath, ["-e", "process.stdin.resume()"], {
          stdin: { stream: "pipe", endOnDone: false },
        }),
      );
      const launcherPid = yield* (yield* ProcessLauncher.ProcessLauncher).currentPid;
      expect(
        AcpSessionRuntime.makePosixProcessTreeController("linux").identity(hosted.pid)?.ppid,
      ).toBe(launcherPid);

      const forget = register(hosted.pid);
      expect(recordedPids()).toContain(hosted.pid);
      forget();
      expect(recordedPids()).not.toContain(hosted.pid);
      expect(() => register(process.pid)).toThrow("Cannot identify spawned provider");
    }).pipe(
      Effect.scoped,
      Effect.provideService(HostProcess.Platform, "linux"),
      Effect.provide(
        ServerConfig.layerTest(process.cwd(), { prefix: "t3-register-launcher-" }).pipe(
          Layer.provideMerge(ProcessLauncher.layerServer),
          Layer.provideMerge(NodeServices.layer),
        ),
      ),
    ),
  );
});
