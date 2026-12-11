import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Layer from "effect/Layer";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as AntigravityInstallation from "./AntigravityInstallation.ts";
const hostPlatform = HostProcess.Platform.defaultValue();
const makeHarness = Effect.fn("test.makeAntigravityInstallation")(function* (options: {
  readonly baseDir: string;
  readonly platform?: NodeJS.Platform;
  readonly path?: string;
  readonly spawner?: ChildProcessSpawner.ChildProcessSpawner["Service"];
}) {
  const installation = yield* AntigravityInstallation.makeAntigravityInstallation({
    baseDir: options.baseDir,
  }).pipe(
    Effect.provideService(HostProcess.Platform, options.platform ?? hostPlatform),
    Effect.provideService(HostProcess.Environment, { PATH: options.path ?? "" }),
    options.spawner === undefined
      ? (effect) => effect
      : Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, options.spawner),
  );
  return { installation };
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))(
  "Antigravity executable resolution",
  (it) => {
    it.effect.skipIf(HostProcess.Platform.defaultValue() === "win32")(
      "accepts only the agy CLI as a custom or PATH executable",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const baseDir = yield* fs
            .makeTempDirectoryScoped({ prefix: "t3-agy-cli-test-" })
            .pipe(Effect.flatMap((directory) => fs.realPath(directory)));
          const cliDirectory = path.join(baseDir, 'cli" ');
          yield* fs.makeDirectory(cliDirectory);
          const siblingDirectory = path.join(baseDir, 'cli"');
          yield* fs.makeDirectory(siblingDirectory);
          yield* fs.writeFileString(path.join(siblingDirectory, "agy"), "other cli", {
            mode: 0o755,
          });
          const cli = path.join(cliDirectory, "antigravity");
          const alias = path.join(cliDirectory, "agy");
          const other = path.join(cliDirectory, "custom-acp");
          yield* fs.writeFileString(
            cli,
            "#!/bin/sh\ncase \"$1\" in\n--version) printf '1.5.18\\n';;\nacp) exit 0;;\n*) exit 1;;\nesac\n",
            { mode: 0o755 },
          );
          yield* fs.symlink(cli, alias);
          yield* fs.writeFileString(other, "other", { mode: 0o755 });
          const { installation } = yield* makeHarness({ baseDir });

          expect(yield* installation.resolve(cli)).toMatchObject({
            executablePath: cli,
            source: "override",
            version: null,
          });
          expect(yield* installation.resolve(alias)).toMatchObject({
            executablePath: alias,
            source: "override",
            version: null,
          });
          expect(yield* installation.resolve("agy", { PATH: cliDirectory })).toMatchObject({
            executablePath: alias,
            source: "override",
            version: null,
          });
          expect(
            yield* installation.resolve(undefined, {
              PATH: `${siblingDirectory}:${cliDirectory}`,
            }),
          ).toMatchObject({
            executablePath: alias,
            source: "path",
            version: "1.5.18",
          });
          expect(yield* installation.resolve(other).pipe(Effect.flip)).toMatchObject({
            operation: "resolve",
          });

          // Version-manager shims dispatch by their invoked name, so the shim path is what runs.
          const shims = path.join(baseDir, "shims");
          const mise = path.join(baseDir, "mise");
          yield* fs.makeDirectory(shims);
          yield* fs.writeFileString(mise, "mise", { mode: 0o755 });
          yield* fs.symlink(mise, path.join(shims, "agy"));
          expect(yield* installation.resolve("agy", { PATH: shims })).toMatchObject({
            executablePath: path.join(shims, "agy"),
            version: null,
          });

          // A synchronous spawn ENOEXEC defect on a non-ELF decoy file must not abort resolution.
          const enoexecSpawner = ChildProcessSpawner.make(() =>
            Effect.die(Object.assign(new Error("spawn ENOEXEC"), { code: "ENOEXEC" })),
          );
          const { installation: enoexecInstallation } = yield* makeHarness({
            baseDir,
            spawner: enoexecSpawner,
          });
          expect(yield* enoexecInstallation.resolve(path.join(shims, "agy"))).toMatchObject({
            executablePath: path.join(shims, "agy"),
            source: "override",
            version: null,
          });
          // An unprobeable PATH agy stays usable as an unversioned fallback, as before probing.
          expect(yield* enoexecInstallation.resolve(undefined, { PATH: shims })).toMatchObject({
            executablePath: path.join(shims, "agy"),
            source: "path",
            version: null,
          });

          const { installation: windows } = yield* makeHarness({ baseDir, platform: "win32" });
          for (const name of ["agy.EXE", "agy.cmd"]) {
            const windowsDirectory = path.join(baseDir, `windows-${name}`);
            yield* fs.makeDirectory(windowsDirectory);
            yield* fs.writeFileString(path.join(windowsDirectory, name), "cli");
            const selected = yield* windows.resolve("agy", { PATH: `"${windowsDirectory}"` });
            expect((yield* fs.realPath(selected.executablePath)).toLowerCase()).toBe(
              (yield* fs.realPath(path.join(windowsDirectory, name))).toLowerCase(),
            );
          }
        }),
    );

    // The mocked Linux PATH walk needs POSIX paths; Windows temp paths contain colons.
    it.effect.skipIf(HostProcess.Platform.defaultValue() === "win32")(
      "probes explicit paths and resolves both compatible and older PATH versions",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const baseDir = yield* fs
            .makeTempDirectoryScoped({ prefix: "t3-agy-path-test-" })
            .pipe(Effect.flatMap((directory) => fs.realPath(directory)));
          const externalDirectory = path.join(baseDir, "external");
          const externalExecutable = path.join(externalDirectory, "agy");
          const probeLog = path.join(baseDir, "agy-probes.txt");
          yield* fs.makeDirectory(externalDirectory);
          const writeFakeAgy = (target: string, version: string) =>
            fs.writeFileString(
              target,
              `#!/bin/sh\nprintf '%s|%s\\n' "$*" "$AGY_CLI_DISABLE_AUTO_UPDATE" >> '${probeLog}'\ncase "$1" in\n--version) printf '%s\\n' '${version}';;\nacp) exit 0;;\n*) exit 1;;\nesac\n`,
              { mode: 0o755 },
            );
          yield* writeFakeAgy(externalExecutable, "1.5.18");
          const { installation } = yield* makeHarness({
            baseDir,
            path: externalDirectory,
          });
          expect(yield* installation.resolve(undefined, { PATH: externalDirectory })).toMatchObject(
            {
              source: "path",
              executablePath: externalExecutable,
              version: "1.5.18",
            },
          );
          // Repeated resolution uses the fingerprinted cache without re-spawning.
          expect(yield* installation.resolve(undefined, { PATH: externalDirectory })).toMatchObject(
            {
              source: "path",
              version: "1.5.18",
            },
          );
          expect((yield* fs.readFileString(probeLog)).trim().split("\n")).toEqual([
            "--version|true",
            "acp --help|true",
          ]);
          expect(yield* installation.resolve(externalExecutable)).toMatchObject({
            executablePath: externalExecutable,
            source: "override",
            version: null,
          });
          expect(yield* installation.resolve("agy")).toMatchObject({ source: "override" });
          expect(
            yield* installation
              .resolve("~/external/agy")
              .pipe(Effect.provideService(HostProcess.HomeDirectory, baseDir)),
          ).toMatchObject({ source: "override", executablePath: externalExecutable });
          expect(
            yield* installation.resolve(path.join(baseDir, "missing")).pipe(Effect.flip),
          ).toMatchObject({
            operation: "resolve",
          });

          const preAcpDirectory = path.join(baseDir, "pre-acp");
          const preAcpExecutable = path.join(preAcpDirectory, "agy");
          yield* fs.makeDirectory(preAcpDirectory);
          yield* fs.writeFileString(
            preAcpExecutable,
            "#!/bin/sh\ncase \"$1\" in\n--version) printf '1.4.5\\n';;\n*) exit 1;;\nesac\n",
            { mode: 0o755 },
          );
          expect(yield* installation.resolve(undefined, { PATH: preAcpDirectory })).toMatchObject({
            source: "path",
            executablePath: preAcpExecutable,
            version: "1.4.5",
          });

          // Launcher shims cache per effective environment so two instances do not share one payload.
          const envShimDirectory = path.join(baseDir, "env-shim");
          const envShimExecutable = path.join(envShimDirectory, "agy");
          yield* fs.makeDirectory(envShimDirectory);
          yield* fs.writeFileString(
            envShimExecutable,
            '#!/bin/sh\ncase "$1" in\n--version) printf \'%s\\n\' "$FAKE_AGY_VERSION";;\nacp) exit 0;;\n*) exit 1;;\nesac\n',
            { mode: 0o755 },
          );
          expect(
            yield* installation.resolve(undefined, {
              PATH: envShimDirectory,
              FAKE_AGY_VERSION: "1.5.11",
            }),
          ).toMatchObject({ source: "path", executablePath: envShimExecutable, version: "1.5.11" });
          expect(
            yield* installation.resolve(undefined, {
              PATH: envShimDirectory,
              FAKE_AGY_VERSION: "1.5.18",
            }),
          ).toMatchObject({ source: "path", executablePath: envShimExecutable, version: "1.5.18" });

          // Changing the launcher file re-probes its version.
          yield* writeFakeAgy(externalExecutable, "1.5.19");
          expect(yield* installation.resolve(undefined, { PATH: externalDirectory })).toMatchObject(
            {
              source: "path",
              executablePath: externalExecutable,
              version: "1.5.19",
            },
          );

          const isolated = yield* makeHarness({ baseDir });
          expect(yield* isolated.installation.resolve().pipe(Effect.flip)).toMatchObject({
            operation: "resolve",
          });
          expect(
            yield* isolated.installation.resolve(undefined, { PATH: externalDirectory }),
          ).toMatchObject({
            source: "path",
            executablePath: externalExecutable,
            version: "1.5.19",
          });
          expect(
            yield* isolated.installation.resolve("agy", { PATH: externalDirectory }),
          ).toMatchObject({
            source: "override",
            executablePath: externalExecutable,
            version: null,
          });

          // A timed-out probe must escalate past SIGTERM and retry after the bounded cooldown.
          let timeoutAttempts = 0;
          const slowBinDir = path.join(baseDir, "slow-bin");
          const slowAgy = path.join(slowBinDir, "agy");
          yield* fs.makeDirectory(slowBinDir);
          yield* fs.writeFileString(slowAgy, "\x7fELF-fake-agy", { mode: 0o755 });
          const hungSpawned = yield* Deferred.make<void>();
          const observedForceKillAfter: Array<unknown> = [];
          const retryingSpawner = ChildProcessSpawner.make((command) =>
            Effect.gen(function* () {
              if (command._tag !== "StandardCommand") {
                return yield* Effect.die("unexpected command");
              }
              observedForceKillAfter.push(command.options.forceKillAfter);
              timeoutAttempts += 1;
              const isVersion = command.args[0] === "--version";
              const shouldHang = timeoutAttempts === 1;
              if (shouldHang) {
                yield* Deferred.succeed(hungSpawned, undefined);
              }
              return ChildProcessSpawner.makeHandle({
                pid: ChildProcessSpawner.ProcessId(999),
                stdin: Sink.drain,
                stdout: shouldHang
                  ? Stream.never
                  : Stream.fromIterable([
                      new TextEncoder().encode(isVersion ? "1.5.18\n" : "acp\n"),
                    ]),
                stderr: Stream.empty,
                all: Stream.empty,
                exitCode: shouldHang
                  ? Effect.never
                  : Effect.succeed(ChildProcessSpawner.ExitCode(0)),
                exitStatus: shouldHang
                  ? Effect.never
                  : Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(0) }),
                isRunning: Effect.succeed(shouldHang),
                kill: () => Effect.void,
                unref: Effect.succeed(Effect.void),
                getInputFd: () => Sink.drain,
                getOutputFd: () => Stream.empty,
              });
            }),
          );
          const { installation: retryInstallation } = yield* makeHarness({
            baseDir,
            spawner: retryingSpawner,
          });
          const unversioned = { source: "path", executablePath: slowAgy, version: null };
          const firstAttempt = yield* retryInstallation
            .resolve(undefined, { PATH: slowBinDir })
            .pipe(Effect.forkScoped);
          yield* Deferred.await(hungSpawned);
          yield* Effect.yieldNow;
          yield* TestClock.adjust("5 seconds");
          // A slow probe keeps the PATH CLI as an unversioned fallback instead of "not installed".
          expect(yield* Fiber.join(firstAttempt)).toMatchObject(unversioned);
          expect(timeoutAttempts).toBe(1);
          // Within the cooldown, passive lookups reuse the cached miss without respawning.
          expect(yield* retryInstallation.resolve(undefined, { PATH: slowBinDir })).toMatchObject(
            unversioned,
          );
          expect(timeoutAttempts).toBe(1);
          // Once the cooldown elapses, the next lookup re-probes and succeeds.
          yield* TestClock.adjust("60 seconds");
          expect(yield* retryInstallation.resolve(undefined, { PATH: slowBinDir })).toMatchObject({
            source: "path",
            executablePath: slowAgy,
            version: "1.5.18",
          });
          expect(timeoutAttempts).toBe(3);
          expect(observedForceKillAfter).toEqual(["1 second", "1 second", "1 second"]);

          // Launcher shims expire in memory so upgrading the underlying tool does not stay stale.
          const launcherDir = path.join(baseDir, "launcher-ttl-bin");
          const launcherAgy = path.join(launcherDir, "agy");
          yield* fs.makeDirectory(launcherDir);
          yield* fs.writeFileString(launcherAgy, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
          let launcherVersion = "1.5.11";
          const launcherSpawner = ChildProcessSpawner.make((command) => {
            if (command._tag !== "StandardCommand") return Effect.die("unexpected command");
            const isVersion = command.args[0] === "--version";
            return Effect.succeed(
              ChildProcessSpawner.makeHandle({
                pid: ChildProcessSpawner.ProcessId(1000),
                stdin: Sink.drain,
                stdout: Stream.fromIterable([
                  new TextEncoder().encode(isVersion ? `${launcherVersion}\n` : "acp\n"),
                ]),
                stderr: Stream.empty,
                all: Stream.empty,
                exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
                exitStatus: Effect.succeed({
                  _tag: "Exited",
                  code: ChildProcessSpawner.ExitCode(0),
                }),
                isRunning: Effect.succeed(false),
                kill: () => Effect.void,
                unref: Effect.succeed(Effect.void),
                getInputFd: () => Sink.drain,
                getOutputFd: () => Stream.empty,
              }),
            );
          });
          const { installation: launcherInstallation } = yield* makeHarness({
            baseDir,
            spawner: launcherSpawner,
          });
          expect(
            yield* launcherInstallation.resolve(undefined, { PATH: launcherDir }),
          ).toMatchObject({ source: "path", executablePath: launcherAgy, version: "1.5.11" });
          launcherVersion = "1.5.22";
          yield* TestClock.adjust("5 minutes");
          expect(
            yield* launcherInstallation.resolve(undefined, { PATH: launcherDir }),
          ).toMatchObject({ source: "path", executablePath: launcherAgy, version: "1.5.22" });
        }),
    );

    // process.env enumeration costs O(N) getenv scans per key, so each copy is O(N²) in its size.
    it.effect.skipIf(HostProcess.Platform.defaultValue() === "win32")(
      "does not copy the process environment once per PATH entry when resolving PATH agy",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const baseDir = yield* fs
            .makeTempDirectoryScoped({ prefix: "t3-agy-env-test-" })
            .pipe(Effect.flatMap((directory) => fs.realPath(directory)));
          const emptyDirectories = ["a", "b", "c", "d", "e"].map((name) =>
            path.join(baseDir, name),
          );
          for (const directory of emptyDirectories) yield* fs.makeDirectory(directory);
          const agyDirectory = path.join(baseDir, "bin");
          yield* fs.makeDirectory(agyDirectory);
          yield* fs.writeFileString(
            path.join(agyDirectory, "agy"),
            `#!/bin/sh\ncase "$1" in\n--version) printf '%s\\n' '1.5.18';;\nacp) exit 0;;\n*) exit 1;;\nesac\n`,
            { mode: 0o755 },
          );
          let enumerations = 0;
          const environment = new Proxy<NodeJS.ProcessEnv>(
            { PATH: [...emptyDirectories, agyDirectory].join(":"), HOME: baseDir },
            {
              ownKeys: (target) => {
                enumerations += 1;
                return Reflect.ownKeys(target);
              },
            },
          );
          const { installation } = yield* makeHarness({ baseDir });
          expect(yield* installation.resolve(undefined, environment)).toMatchObject({
            source: "path",
            version: "1.5.18",
          });
          // The script is a launcher: a cached resolution reads PATH and reuses its env hash.
          enumerations = 0;
          expect(yield* installation.resolve(undefined, environment)).toMatchObject({
            source: "path",
            version: "1.5.18",
          });
          expect(enumerations).toBe(0);
        }),
    );
  },
);
