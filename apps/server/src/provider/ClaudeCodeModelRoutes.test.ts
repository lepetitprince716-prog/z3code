import { assert, describe, it } from "@effect/vitest";
import { type ModelSelection, ProviderInstanceId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";

import { makeClaudeCodeModelRoutes } from "./ClaudeCodeModelRoutes.ts";
import {
  BUNDLED_CLAUDE_MODEL_CATALOG,
  resolveClaudeCatalogApiModelId,
} from "./ClaudeModelCatalog.ts";

describe("Claude Code model routes", () => {
  it.effect("starts the first turn without waiting for an unrequested version check", () =>
    Effect.gen(function* () {
      const routes = yield* makeClaudeCodeModelRoutes(() => Effect.succeed("same settings"));
      const first = yield* routes
        .route(BUNDLED_CLAUDE_MODEL_CATALOG, "/project")
        .pipe(Effect.timeoutOption("1 second"), Effect.forkChild({ startImmediately: true }));
      yield* TestClock.adjust("1 second");
      assert.deepStrictEqual(yield* Fiber.join(first), Option.some(BUNDLED_CLAUDE_MODEL_CATALOG));
    }),
  );

  it.effect("a turn with its own model settings never waits for unrelated routes", () =>
    Effect.gen(function* () {
      const routes = yield* makeClaudeCodeModelRoutes(() => Effect.succeed("same settings"));
      yield* routes.beginProbe;
      const custom = yield* routes
        .route(BUNDLED_CLAUDE_MODEL_CATALOG, "/project", { availableModels: ["haiku"] })
        .pipe(Effect.timeoutOption("1 second"), Effect.forkChild({ startImmediately: true }));
      yield* TestClock.adjust("1 second");
      assert.deepStrictEqual(yield* Fiber.join(custom), Option.some(BUNDLED_CLAUDE_MODEL_CATALOG));
    }),
  );

  it.effect(
    "a turn started while the first version check is running waits for its model routes",
    () =>
      Effect.gen(function* () {
        const haiku = {
          instanceId: ProviderInstanceId.make("claudeAgent"),
          model: "claude-haiku-4-5",
        } satisfies ModelSelection;
        const routes = yield* makeClaudeCodeModelRoutes(() => Effect.succeed("same settings"));
        yield* routes.beginProbe;
        const early = yield* routes
          .route(BUNDLED_CLAUDE_MODEL_CATALOG, "/project")
          .pipe(Effect.forkChild({ startImmediately: true }));
        yield* routes.record("/project", [
          { value: "haiku", resolvedModel: "us.anthropic.claude-haiku-4-5-20251001-v1:0" },
        ]);
        yield* routes.settle;
        assert.strictEqual(
          resolveClaudeCatalogApiModelId(yield* Fiber.join(early), haiku),
          "haiku",
        );

        // The version check releases waiting turns even before any session reports models.
        const unprobed = yield* makeClaudeCodeModelRoutes(() => Effect.succeed("same settings"));
        yield* unprobed.beginProbe;
        const waiting = yield* unprobed
          .route(BUNDLED_CLAUDE_MODEL_CATALOG, "/project")
          .pipe(Effect.forkChild({ startImmediately: true }));
        yield* unprobed.settle;
        assert.strictEqual(yield* Fiber.join(waiting), BUNDLED_CLAUDE_MODEL_CATALOG);

        const stuck = yield* makeClaudeCodeModelRoutes(() => Effect.succeed("same settings"));
        yield* stuck.beginProbe;
        const fallback = yield* stuck
          .route(BUNDLED_CLAUDE_MODEL_CATALOG, "/project")
          .pipe(Effect.forkChild({ startImmediately: true }));
        yield* TestClock.adjust("2 minutes");
        assert.strictEqual(yield* Fiber.join(fallback), BUNDLED_CLAUDE_MODEL_CATALOG);
        // Later turns, steers and effort changes do not wait for the stuck check again.
        const later = yield* stuck
          .route(BUNDLED_CLAUDE_MODEL_CATALOG, "/project")
          .pipe(Effect.timeoutOption("1 second"), Effect.forkChild({ startImmediately: true }));
        yield* TestClock.adjust("1 second");
        assert.deepStrictEqual(yield* Fiber.join(later), Option.some(BUNDLED_CLAUDE_MODEL_CATALOG));
      }),
  );
});
