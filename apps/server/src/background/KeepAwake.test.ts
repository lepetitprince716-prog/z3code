import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import { ProcessRunner, type ProcessRunInput } from "../processRunner.ts";
import * as KeepAwake from "./KeepAwake.ts";
import * as LidSleep from "./LidSleep.ts";

describe("Mac lid sleep", () => {
  function fixture(initial: string, approve = true) {
    const requests: ProcessRunInput[] = [];
    let status = initial;
    const runner = Layer.succeed(ProcessRunner, {
      run: (request) =>
        Effect.sync(() => {
          requests.push(request);
          const write = request.command === "/usr/bin/osascript";
          if (write && approve) {
            status = request.args[1]?.includes("disablesleep 1")
              ? " SleepDisabled  1"
              : " SleepDisabled  0";
          }
          return {
            code: ChildProcessSpawner.ExitCode(write && !approve ? 1 : 0),
            stdout: write ? "" : status,
            stderr: "",
            timedOut: false,
            stdoutTruncated: false,
            stderrTruncated: false,
            stdoutInvalidUtf8: false,
            stderrInvalidUtf8: false,
          };
        }),
    });
    const layer = Layer.merge(runner, Layer.succeed(HostProcess.Platform, "darwin"));
    return { requests, service: LidSleep.make.pipe(Effect.provide(layer)) };
  }

  it.effect("reads the system override, not the idle timer, and only asks to change it", () =>
    Effect.gen(function* () {
      const { requests, service } = fixture(
        "System-wide power settings:\n SleepDisabled\t1\nCurrently in use:\n sleep 10",
      );
      const lid = yield* service;
      expect(yield* lid.read).toBe(true);
      expect(yield* lid.set(true)).toBe(true);
      expect(requests.every(({ command }) => command === "/usr/bin/pmset")).toBe(true);
      expect(yield* lid.set(false)).toBe(true);
      expect(yield* lid.set(true)).toBe(true);
      const prompts = requests.filter(({ command }) => command === "/usr/bin/osascript");
      expect(prompts.map(({ args }) => args[1])).toEqual([
        expect.stringMatching(/pmset -a disablesleep 0".*with administrator privileges$/),
        expect.stringMatching(/pmset -a disablesleep 1".*with administrator privileges$/),
      ]);
      expect(requests.at(-1)).toMatchObject({ command: "/usr/bin/pmset", args: ["-g"] });
    }),
  );

  it.effect("does not report success after a cancelled prompt or unreadable status", () =>
    Effect.gen(function* () {
      const lid = yield* fixture(
        "Currently in use:\n sleep 0 (sleep prevented by caffeinate)",
        false,
      ).service;
      expect(yield* lid.read).toBe(false);
      expect(yield* lid.set(true)).toBe(false);
      expect(yield* lid.read).toBe(false);
      const { requests, service } = fixture("SleepDisabled ?\n sleep 0");
      const unknown = yield* service;
      expect(yield* unknown.read).toBeNull();
      expect(yield* unknown.set(false)).toBe(false);
      expect(requests.some(({ command }) => command === "/usr/bin/osascript")).toBe(false);
    }),
  );
});

describe("KeepAwake.holdWhileWanted", () => {
  it.effect("keeps one hold across a gap shorter than the grace and releases after it", () =>
    Effect.gen(function* () {
      const wanted = yield* Queue.unbounded<boolean>();
      const transitions = yield* Queue.unbounded<"held" | "released">();
      const hold = Effect.acquireRelease(Queue.offer(transitions, "held"), () =>
        Queue.offer(transitions, "released"),
      ).pipe(Effect.andThen(Effect.never), Effect.scoped);
      yield* KeepAwake.holdWhileWanted(Stream.fromQueue(wanted), hold, "60 seconds").pipe(
        Effect.forkScoped,
      );

      yield* Queue.offer(wanted, true);
      expect(yield* Queue.take(transitions)).toBe("held");

      yield* Queue.offer(wanted, false);
      yield* TestClock.adjust("30 seconds");
      yield* Queue.offer(wanted, true);
      yield* TestClock.adjust("120 seconds");
      expect(yield* Queue.size(transitions)).toBe(0);

      yield* Queue.offer(wanted, false);
      yield* TestClock.adjust("120 seconds");
      expect(yield* Queue.take(transitions)).toBe("released");
      expect(yield* Queue.size(transitions)).toBe(0);
    }),
  );
});
