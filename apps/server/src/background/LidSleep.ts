import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { ProcessRunner } from "../processRunner.ts";

export class LidSleep extends Context.Service<
  LidSleep,
  {
    readonly read: Effect.Effect<boolean | null>;
    readonly set: (enabled: boolean) => Effect.Effect<boolean>;
  }
>()("t3/background/LidSleep") {}

function readOverride(output: string): boolean | null {
  const value = /^\s*SleepDisabled\s+([01])\s*$/m.exec(output);
  if (value) return value[1] === "1";
  // pmset may omit the override until the first change. The idle sleep timer is unrelated.
  if (!output.includes("SleepDisabled") && /^\s*sleep\s+\d+/m.test(output)) return false;
  return null;
}

export const make = Effect.gen(function* () {
  const runner = yield* ProcessRunner;
  const platform = yield* HostProcess.Platform;
  const read = Effect.fn("LidSleep.read")(
    function* () {
      if (platform !== "darwin") return null;
      const result = yield* runner.run({
        command: "/usr/bin/pmset",
        args: ["-g"],
        timeout: "5 seconds",
      });
      return result.code === 0 ? readOverride(result.stdout) : null;
    },
    Effect.orElseSucceed(() => null),
  );

  const set = Effect.fn("LidSleep.set")(
    function* (enabled: boolean) {
      const current = yield* read();
      if (current === null) return false;
      if (enabled === current) return true;
      // macOS owns the administrator dialog. Neither the browser nor the server receives a password.
      const script = enabled
        ? 'do shell script "/usr/bin/pmset -a disablesleep 1" with prompt "z3code: keep this Mac awake with its lid closed." with administrator privileges'
        : 'do shell script "/usr/bin/pmset -a disablesleep 0" with prompt "z3code: allow this Mac to sleep again." with administrator privileges';
      const result = yield* runner.run({
        command: "/usr/bin/osascript",
        args: ["-e", script],
        timeout: "90 seconds",
      });
      return result.code === 0 && (yield* read()) === enabled;
    },
    Effect.orElseSucceed(() => false),
  );
  return LidSleep.of({ read: read(), set });
});

export const layer = Layer.effect(LidSleep, make);
