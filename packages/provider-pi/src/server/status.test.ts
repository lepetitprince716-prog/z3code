import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import {
  buildInitialPiProviderSnapshot,
  checkPiProviderStatus,
  piSessionInventory,
  withPiSessionInventory,
} from "./status.ts";

const encoder = new TextEncoder();
function processHandle(input: {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number;
  /** Holds stdout and the exit back until it completes, like a CLI slow to answer. */
  readonly answered?: Effect.Effect<void>;
}) {
  const answered = input.answered ?? Effect.void;
  const bytes = (value: string | undefined) =>
    value === undefined || value.length === 0
      ? Stream.empty
      : Stream.succeed(encoder.encode(value));
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(900_000_001),
    exitCode: Effect.as(answered, ChildProcessSpawner.ExitCode(input.exitCode ?? 0)),
    exitStatus: Effect.as(answered, {
      _tag: "Exited",
      code: ChildProcessSpawner.ExitCode(input.exitCode ?? 0),
    }),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    unref: Effect.succeed(Effect.void),
    stdin: Sink.drain,
    stdout: Stream.unwrap(Effect.as(answered, bytes(input.stdout))),
    stderr: bytes(input.stderr),
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
  });
}

function piProbeSpawner(version: string) {
  return ChildProcessSpawner.make((command) => {
    const args = ChildProcess.isStandardCommand(command) ? command.args : [];
    return Effect.succeed(
      args.includes("--version")
        ? processHandle({ stdout: `pi ${version}\n` })
        : processHandle({ stderr: "RPC startup failed", exitCode: 1 }),
    );
  });
}

const settings = {
  enabled: true,
  binaryPath: "pi",
  launchArgs: "",
  customModels: [],
} as const;

const BROKEN_ADVISORY = {
  status: "broken",
  message: null,
  recommendedVersion: null,
  recommendedRange: ">=1.0.0",
} as const;

describe("PiProvider", () => {
  it.effect("reports a version the policy rates broken as an error", () =>
    Effect.gen(function* () {
      const snapshot = yield* checkPiProviderStatus(settings, undefined, () =>
        Effect.succeed(BROKEN_ADVISORY),
      ).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, piProbeSpawner("0.84.2")),
      );
      assert.equal(snapshot.status, "error");
      assert.equal(snapshot.version, "0.84.2");
      assert.include(snapshot.message ?? "", "Pi 0.84.2 does not work");
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("keeps compatible Pi selectable before any session", () =>
    Effect.gen(function* () {
      const snapshot = yield* checkPiProviderStatus(settings).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, piProbeSpawner("0.84.3")),
      );
      assert.equal(snapshot.status, "ready");
      assert.equal(snapshot.auth.status, "unknown");
      assert.deepEqual(
        snapshot.models.map((model) => model.slug),
        ["default"],
      );
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect.each([
    {
      label: "never answers",
      versionDelay: "Infinity",
      status: "error",
      version: null,
      message: "Pi CLI is installed but timed out while running `pi --version`.",
      probesAfterVersion: false,
    },
  ] as const)("gives `pi --version` 10 s when it $label", (row) =>
    Effect.gen(function* () {
      const spawned: Array<string> = [];
      const spawner = ChildProcessSpawner.make((command) => {
        const args = ChildProcess.isStandardCommand(command) ? command.args : [];
        spawned.push(args.join(" "));
        return Effect.succeed(
          args.includes("--version")
            ? processHandle({ stdout: "pi 0.84.3\n", answered: Effect.sleep(row.versionDelay) })
            : processHandle({ stderr: "RPC startup failed", exitCode: 1 }),
        );
      });
      const fiber = yield* checkPiProviderStatus(settings).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.forkChild,
      );
      yield* TestClock.adjust("10 seconds");
      const snapshot = yield* Fiber.join(fiber);
      assert.equal(snapshot.status, row.status);
      assert.equal(snapshot.version, row.version);
      assert.include(snapshot.message ?? "", row.message);
      assert.equal(spawned.length > 1, row.probesAfterVersion);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("advertises a model's service tiers beside its thinking levels", () =>
    Effect.gen(function* () {
      const base = yield* buildInitialPiProviderSnapshot(settings);
      const snapshot = withPiSessionInventory(
        base,
        settings,
        piSessionInventory(
          {
            models: [
              {
                provider: "columbia-codex",
                id: "gpt-6.1-sol",
                reasoning: true,
                serviceTiers: [
                  { id: "priority", name: "Fast", description: "2x speed, increased usage" },
                  { id: "ultrafast", name: "Ultrafast" },
                ],
              },
              { provider: "anthropic", id: "claude-sonnet-4", reasoning: true },
            ],
          },
          undefined,
          undefined,
        ),
      );
      const descriptors = (slug: string) =>
        snapshot.models.find((model) => model.slug === slug)?.capabilities?.optionDescriptors ?? [];
      assert.deepEqual(
        descriptors("columbia-codex/gpt-6.1-sol").map((descriptor) => descriptor.id),
        ["thinking", "serviceTier"],
      );
      assert.deepEqual(descriptors("columbia-codex/gpt-6.1-sol")[1], {
        id: "serviceTier",
        label: "Service Tier",
        type: "select",
        options: [
          { id: "default", label: "Standard", isDefault: true },
          { id: "priority", label: "Fast", description: "2x speed, increased usage" },
          { id: "ultrafast", label: "Ultrafast" },
        ],
        currentValue: "default",
      });
      assert.deepEqual(
        descriptors("anthropic/claude-sonnet-4").map((descriptor) => descriptor.id),
        ["thinking"],
      );
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
