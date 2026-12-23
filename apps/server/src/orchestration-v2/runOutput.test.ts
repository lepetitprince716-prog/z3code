import { assert, it } from "@effect/vitest";
import { NodeId, type OrchestrationV2Run, RunId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import { checkOutput, delegatedTaskOutput } from "./runOutput.ts";

const open = { type: "object", properties: { verdict: { type: "string" } }, required: ["verdict"] };
const closed = { ...open, additionalProperties: false };

it.effect("a closed schema turns down a key it does not name, and an open one keeps it", () =>
  Effect.gen(function* () {
    const extra = '{"verdict":"merge","note":"kept"}';
    assert.deepStrictEqual(yield* checkOutput(open, extra), Result.succeed(JSON.parse(extra)));
    const rejected = yield* checkOutput(closed, extra);
    assert.isTrue(Result.isFailure(rejected));
    assert.isTrue(Result.isSuccess(yield* checkOutput(closed, '{"verdict":"merge"}')));
  }),
);

it("a task's output comes from the run it started and that run's continuations", () => {
  const first = { id: RunId.make("run:1"), ordinal: 1, status: "cancelled", outputSchema: open };
  const answered = {
    ...first,
    id: RunId.make("run:2"),
    ordinal: 2,
    status: "completed",
    output: { value: { verdict: "merge" }, submittedAt: "2026-12-23T00:00:00.000Z" },
  };
  const outputWith = (later: object) =>
    delegatedTaskOutput(
      [first, { ...answered, ...later }] as unknown as ReadonlyArray<OrchestrationV2Run>,
      first as unknown as OrchestrationV2Run,
    );
  assert.deepEqual(outputWith({ restartContinuationOfRunId: first.id }), answered.output);
  assert.isNull(outputWith({}));
  // Resumed after the task had settled, so another task owns it.
  assert.isNull(
    outputWith({
      usageLimitContinuationOfRunId: first.id,
      delegatedTaskId: NodeId.make("node:resumed"),
    }),
  );
  assert.isNull(outputWith({ restartContinuationOfRunId: first.id, status: "rolled_back" }));
});
