#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Console from "effect/Console";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { median, round } from "./core/report.ts";
import { descendantsOf, freePort, MetricsError, nowMs, output } from "./core/run.ts";

interface Sample {
  readonly startupMs: number;
  readonly idleKiB: number;
}

interface Footprint extends Sample {
  readonly buildBytes: number;
}

const metrics = ["startupMs", "idleKiB", "buildBytes"] as const;
const encodeSummary = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export function regressions(reference: Footprint, current: Footprint) {
  return metrics.filter((key) => current[key] * 10 > reference[key] * 11);
}

const build = Effect.fn("footprint.build")(function* (checkout: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dist = path.resolve(checkout, "apps/server/dist");
  const bin = path.join(dist, "bin.mjs");
  if (!(yield* fs.exists(bin)) || !(yield* fs.exists(path.join(dist, "client/index.html")))) {
    return yield* new MetricsError({ message: `Run vp run build in ${checkout} first.` });
  }
  let buildBytes = 0;
  for (const file of yield* fs.readDirectory(dist, { recursive: true })) {
    const info = yield* fs.stat(path.join(dist, file));
    if (info.type === "File") buildBytes += Number(info.size);
  }
  return { bin, buildBytes, samples: [] as Sample[] };
});

const sample = Effect.fn("footprint.sample")(function* (bin: string, revision: string) {
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const node = yield* HostProcess.ExecutablePath;
  const base = yield* fs.makeTempDirectoryScoped({ prefix: "z3code-footprint-" });
  const port = (yield* HostProcess.Environment).PORT ?? String(yield* freePort);
  const ready = yield* Deferred.make<void>();
  const started = yield* nowMs;
  const server = yield* spawner.spawn(
    ChildProcess.make(node, [bin, "serve", "--base-dir", base, "--port", port], {
      cwd: base,
      env: { PATH: "/usr/bin:/bin", TMPDIR: base },
      extendEnv: false,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      forceKillAfter: "5 seconds",
    }),
  );
  for (const stream of [server.stdout, server.stderr]) {
    yield* stream.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        line.includes("z3code server is ready.") ? Deferred.succeed(ready, undefined) : Effect.void,
      ),
      Effect.forkScoped,
    );
  }
  yield* Deferred.await(ready).pipe(
    Effect.raceFirst(
      server.exitCode.pipe(
        Effect.flatMap((code) =>
          Effect.fail(
            new MetricsError({ message: `Server exited before startup (code ${code}).` }),
          ),
        ),
      ),
    ),
    Effect.timeout("45 seconds"),
  );
  const startupMs = (yield* nowMs) - started;
  // Give startup allocations the same settling window on each side of the comparison.
  yield* Effect.sleep("5 seconds");
  const children = yield* descendantsOf(Number(server.pid));
  if (children.length) {
    const path = yield* Path.Path;
    const processes = yield* output("ps", ["-o", "comm=", "-p", children.join(",")]);
    const names = Option.match(processes, {
      onNone: () => "names unavailable",
      onSome: (lines) =>
        lines
          .split("\n")
          .map((line) => path.basename(line.trim()))
          .join(", "),
    });
    return yield* new MetricsError({
      message: `Idle ${revision} server retained child processes (${children.length}): ${names}.`,
    });
  }
  const rss = yield* output("ps", ["-o", "rss=", "-p", String(server.pid)]);
  const idleKiB = Number(Option.getOrUndefined(rss));
  if (!Number.isFinite(idleKiB) || idleKiB <= 0 || !(yield* server.isRunning)) {
    return yield* new MetricsError({ message: "Could not read idle server memory." });
  }
  return { startupMs, idleKiB };
}, Effect.scoped);

const summarize = (side: Effect.Success<ReturnType<typeof build>>): Footprint => ({
  startupMs: median(side.samples.map((row) => row.startupMs))!,
  idleKiB: median(side.samples.map((row) => row.idleKiB))!,
  buildBytes: side.buildBytes,
});

const footprint = Command.make(
  "footprint",
  {
    checkout: Flag.String("checkout").pipe(Flag.withDefault(".")),
    reference: Flag.String("reference").pipe(
      Flag.withDescription("Compare against this built checkout on the same machine."),
      Flag.optional,
    ),
    rounds: Flag.Int("rounds").pipe(
      Flag.withSchema(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
      Flag.withDefault(8),
    ),
  },
  Effect.fn("footprint")(function* ({ checkout, reference, rounds }) {
    const current = yield* build(checkout);
    const baseline = Option.isSome(reference) ? yield* build(reference.value) : undefined;
    const sides = baseline ? [baseline, current] : [current];
    for (let roundIndex = 0; roundIndex < rounds; roundIndex++) {
      // Reverse each pair so a change in machine load does not always favor the same side.
      for (const side of roundIndex % 2 === 0 ? sides : sides.toReversed()) {
        side.samples.push(yield* sample(side.bin, side === current ? "current" : "reference"));
      }
    }
    const result = summarize(current);
    const before = baseline && summarize(baseline);
    const failed = before ? regressions(before, result) : [];
    yield* Console.log(
      yield* encodeSummary({
        rounds,
        current: result,
        reference: before,
        samples: current.samples,
        referenceSamples: baseline?.samples,
        failed,
      }),
    );
    if (before && failed.length) {
      return yield* new MetricsError({
        message: failed
          .map((name) => `${name} grew by ${round(100 * (result[name] / before[name] - 1))}%`)
          .join(", "),
      });
    }
  }),
);

if (import.meta.main) {
  Command.run(footprint, { version: "1" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
