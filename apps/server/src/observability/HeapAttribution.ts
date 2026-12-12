// @effect-diagnostics nodeBuiltinImport:off - only node:v8 exposes a heap reading cheap enough to take per span.
import * as NodeV8 from "node:v8";

import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";
import type * as Scope from "effect/Scope";
import * as Tracer from "effect/Tracer";

const MB = 1024 * 1024;
// Smaller growth is noise from concurrent fibers; an attribute on every span would bloat exports.
const SPAN_GROWTH_ATTRIBUTE_BYTES = 8 * MB;
const SPIKE_GROWTH_BYTES = 128 * MB;
const SPIKE_WINDOW_MS = 10_000;
const SPIKE_COOLDOWN_MS = 60_000;
const SAMPLE_SPACING_MS = 1_000;
const RECENT_SPANS = 32;
const REPORTED_SPANS = 8;

const readHeapUsed = () => NodeV8.getHeapStatistics().used_heap_size;

interface Growth {
  readonly name: string;
  readonly growthBytes: number;
}

/**
 * Heap growth is approximate: it includes other fibers' allocations and GC, so it names
 * suspects, not culprits. A spike lists what was open or just grew.
 */
export const make = (tracer: Tracer.Tracer, heapUsed: () => number = readHeapUsed) =>
  Effect.sync(() => {
    // Spans record how many samples preceded them: span times are zero when tracer timing is off.
    let sampleCount = 0;
    const open = new Map<
      Tracer.Span,
      { readonly name: string; readonly startHeap: number; readonly startedAfter: number }
    >();
    const recent: Array<Growth & { readonly endedAfter: number }> = [];
    const samples: Array<{ readonly heap: number; readonly atMs: number; readonly index: number }> =
      [];
    let cooldownUntilMs = 0;
    // Opened by span activity, so an idle server takes no samples.
    const activity = Latch.makeUnsafe(false);

    const wrapped = Tracer.make({
      ...(tracer.context === undefined ? {} : { context: tracer.context }),
      span(options) {
        const span = tracer.span(options);
        const startHeap = heapUsed();
        open.set(span, { name: options.name, startHeap, startedAfter: sampleCount });
        activity.openUnsafe();
        const end = span.end.bind(span);
        span.end = (endTime, exit) => {
          open.delete(span);
          activity.openUnsafe();
          const growthBytes = heapUsed() - startHeap;
          if (growthBytes >= SPAN_GROWTH_ATTRIBUTE_BYTES) {
            span.attribute("memory.heap_growth_bytes", growthBytes);
            recent.push({ name: options.name, growthBytes, endedAfter: sampleCount });
            if (recent.length > RECENT_SPANS) recent.shift();
          }
          end(endTime, exit);
        };
        return span;
      },
    });

    const sample = Effect.fnUntraced(function* (nowMs: number) {
      const heap = heapUsed();
      samples.push({ heap, atMs: nowMs, index: sampleCount++ });
      while (samples[0] !== undefined && samples[0].atMs < nowMs - SPIKE_WINDOW_MS) {
        samples.shift();
      }
      if (nowMs < cooldownUntilMs) return;
      const growthBytes = heap - Math.min(...samples.map((entry) => entry.heap));
      if (growthBytes < SPIKE_GROWTH_BYTES) return;
      cooldownUntilMs = nowMs + SPIKE_COOLDOWN_MS;
      const windowStart = samples[0]?.index ?? 0;
      const suspects = [
        // Spans open since before the window, such as subscriptions, would claim all of its growth.
        ...[...open.values()]
          .filter(({ startedAfter }) => startedAfter >= windowStart)
          .map(({ name, startHeap }) => ({ name, growthBytes: heap - startHeap })),
        ...recent.filter(({ endedAfter }) => endedAfter >= windowStart),
      ]
        .filter((suspect) => suspect.growthBytes >= SPAN_GROWTH_ATTRIBUTE_BYTES)
        .toSorted((left, right) => right.growthBytes - left.growthBytes)
        .slice(0, REPORTED_SPANS)
        .map(({ name, growthBytes }) => `${name} +${Math.round(growthBytes / MB)} MB`);
      recent.length = 0;
      // A span, not a log: this fiber starts before the server logger is provided.
      yield* Effect.void.pipe(
        Effect.withSpan("server.heap.spike", {
          root: true,
          level: "Warn",
          attributes: {
            heapUsedMb: Math.round(heap / MB),
            growthMb: Math.round(growthBytes / MB),
            suspects,
          },
        }),
      );
    });

    // Waits for span activity, then samples at most once a second; no timer runs while idle.
    let lastSampleAtMs = Number.NEGATIVE_INFINITY;
    const next = Effect.gen(function* () {
      yield* activity.await;
      activity.closeUnsafe();
      const sinceLast = (yield* Clock.currentTimeMillis) - lastSampleAtMs;
      if (sinceLast < SAMPLE_SPACING_MS) {
        yield* Effect.sleep(Duration.millis(SAMPLE_SPACING_MS - sinceLast));
      }
      lastSampleAtMs = yield* Clock.currentTimeMillis;
      yield* sample(lastSampleAtMs);
    });

    const run: Effect.Effect<void, never, Scope.Scope> = next.pipe(
      Effect.forever,
      Effect.withTracer(wrapped),
      Effect.forkScoped,
      Effect.asVoid,
    );

    return { tracer: wrapped, run };
  });
