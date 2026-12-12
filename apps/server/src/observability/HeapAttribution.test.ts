import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import * as Tracer from "effect/Tracer";

import * as HeapAttribution from "./HeapAttribution.ts";

const MB = 1024 * 1024;

it.effect("samples the heap only while spans start, and reports a spike", () =>
  Effect.gen(function* () {
    const spans: Array<string> = [];
    const inner = Tracer.make({
      span(options) {
        spans.push(options.name);
        return new Tracer.NativeSpan(options);
      },
    });
    let heap = 100 * MB;
    let reads = 0;
    const heapAttribution = yield* HeapAttribution.make(inner, () => {
      reads++;
      return heap;
    });
    yield* heapAttribution.run;
    const traced = (name: string) =>
      Effect.void.pipe(Effect.withSpan(name), Effect.withTracer(heapAttribution.tracer));

    yield* TestClock.adjust("10 minutes");
    assert.equal(reads, 0);

    yield* traced("work");
    yield* TestClock.adjust("1 second");
    const afterOneSpan = reads;
    yield* TestClock.adjust("10 minutes");
    assert.equal(reads, afterOneSpan);

    yield* traced("before");
    yield* TestClock.adjust("1 second");
    assert.notInclude(spans, "server.heap.spike");
    heap += 200 * MB;
    yield* traced("allocates");
    yield* TestClock.adjust("1 second");
    assert.include(spans, "server.heap.spike");
  }),
);
