import * as NodeOS from "node:os";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import {
  makeClaudeContinuationGroupKey,
  makeClaudeEnvironment,
  mergeClaudeProcessEnvironment,
  resolveClaudeHomePath,
} from "./ClaudeHome.ts";

it.layer(NodeServices.layer)("ClaudeHome", (it) => {
  describe("Claude home resolution", () => {
    it.effect("resolves configured Claude HOME and stamps the continuation key with it", () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const homePath = "~/.claude-work";
        const resolved = path.resolve(NodeOS.homedir(), ".claude-work");

        expect(yield* resolveClaudeHomePath({ homePath })).toBe(resolved);
        expect((yield* makeClaudeEnvironment({ homePath })).CLAUDE_CONFIG_DIR).toBe(resolved);
        expect(yield* makeClaudeContinuationGroupKey({ homePath })).toBe(`claude:home:${resolved}`);
      }),
    );

    it.effect("uses inherited CLAUDE_CONFIG_DIR when homePath is empty", () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const inherited = path.resolve("/tmp/claude-inherited");
        const environment = { CLAUDE_CONFIG_DIR: inherited };

        expect(yield* resolveClaudeHomePath({ homePath: "" }, environment)).toBe(inherited);
        expect(yield* makeClaudeContinuationGroupKey({ homePath: "" }, environment)).toBe(
          `claude:home:${inherited}`,
        );

        const explicit = path.resolve(NodeOS.homedir(), ".claude-work");
        expect(yield* resolveClaudeHomePath({ homePath: "~/.claude-work" }, environment)).toBe(
          explicit,
        );
      }),
    );
  });

  it.effect("drops the launching session and leaves the entrypoint to the SDK", () =>
    Effect.gen(function* () {
      const host = {
        CLAUDE_CODE_ENTRYPOINT: "claude-desktop",
        CLAUDECODE: "1",
        CLAUDE_CODE_SESSION_ID: "host-session",
        CLAUDE_CODE_MESSAGING_SOCKET: "/tmp/host-claude.sock",
        CLAUDE_EFFORT: "high",
        ELECTRON_RUN_AS_NODE: "1",
        KEEP: "1",
      };
      const instance = [
        { name: "CLAUDE_CODE_ENTRYPOINT", value: "instance" },
        { name: "CLAUDE_EFFORT", value: "low" },
      ];

      expect(yield* mergeClaudeProcessEnvironment(undefined, host)).toEqual({
        KEEP: "1",
      });
      expect(yield* mergeClaudeProcessEnvironment(instance, host)).toEqual({
        CLAUDE_EFFORT: "low",
        KEEP: "1",
      });
    }),
  );
});
