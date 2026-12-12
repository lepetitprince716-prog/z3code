import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import * as HostProcess from "./HostProcess.ts";
import { resolveSelfInvocation, selfInvocationArgs } from "./nodeRuntime.ts";

describe("Self invocation", () => {
  it.effect("runs the entrypoint script with the current runtime", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const invocation = yield* resolveSelfInvocation().pipe(
        Effect.provideService(HostProcess.ExecutablePath, "/runtime/node"),
        Effect.provideService(HostProcess.Arguments, ["/runtime/node", "dist/bin.mjs", "serve"]),
      );
      expect(invocation.command).toBe("/runtime/node");
      expect(invocation.entrypoint).toBe(path.resolve("dist/bin.mjs"));
      expect(selfInvocationArgs(invocation, ["acp-mcp-bridge"])).toEqual([
        path.resolve("dist/bin.mjs"),
        "acp-mcp-bridge",
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});

describe("Node runtime selection", () => {
  it.effect("keeps the current Node or Electron runtime without requiring Node on PATH", () =>
    Effect.gen(function* () {
      for (const executable of ["/runtime/node", "/Applications/T3 Code.app/Electron"]) {
        expect(
          yield* resolveSelfInvocation().pipe(
            Effect.map(({ command }) => command),
            Effect.provideService(HostProcess.Environment, { PATH: "" }),
            Effect.provideService(HostProcess.ExecutablePath, executable),
          ),
        ).toBe(executable);
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
