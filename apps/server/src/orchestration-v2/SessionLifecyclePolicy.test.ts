import { DEFAULT_SERVER_SETTINGS, type SessionLifecycleSettings } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  automaticReclaimCount,
  hibernateAfterIdleMs,
  nextReclaimCheckAt,
  RECLAIM_CHECK_INTERVAL_MS,
  RECLAIMABLE_IDLE_MS,
  reclaimCandidates,
} from "./SessionLifecyclePolicy.ts";

const defaults = DEFAULT_SERVER_SETTINGS.sessionLifecycle;
const settings = (overrides: Partial<SessionLifecycleSettings>) => ({ ...defaults, ...overrides });
const minutes = (count: number) => count * 60_000;
const now = minutes(24 * 60);

describe("session lifecycle policy", () => {
  it("defaults to a day, a limit of eight and the pressure rule on", () => {
    expect(hibernateAfterIdleMs(defaults)).toBe(minutes(24 * 60));
    expect(defaults.warmSessionLimit).toBe(8);
    expect(defaults.hibernateUnderMemoryPressure).toBe(true);
  });

  it("offers only sessions idle for 30 minutes, least recently used first", () => {
    const sessions = [
      { id: "busy", idleSinceMs: null },
      { id: "recent", idleSinceMs: now - minutes(29) },
      { id: "older", idleSinceMs: now - minutes(31) },
      { id: "oldest", idleSinceMs: now - minutes(90) },
      { id: "exactly", idleSinceMs: now - RECLAIMABLE_IDLE_MS },
    ];
    expect(reclaimCandidates(sessions, now).map((session) => session.id)).toEqual([
      "oldest",
      "older",
      "exactly",
    ]);
  });

  it("asks for the sessions above the limit, or one under memory pressure", () => {
    expect(automaticReclaimCount({ warmCount: 8, settings: defaults, memoryPressure: false })).toBe(
      0,
    );
    expect(
      automaticReclaimCount({ warmCount: 11, settings: defaults, memoryPressure: false }),
    ).toBe(3);
    expect(automaticReclaimCount({ warmCount: 2, settings: defaults, memoryPressure: true })).toBe(
      1,
    );
    expect(automaticReclaimCount({ warmCount: 11, settings: defaults, memoryPressure: true })).toBe(
      3,
    );
  });

  it("does nothing for a rule that is turned off", () => {
    const off = settings({ warmSessionLimit: null, hibernateUnderMemoryPressure: false });
    expect(automaticReclaimCount({ warmCount: 40, settings: off, memoryPressure: true })).toBe(0);
    const sessions = Array.from({ length: 40 }, (_, index) => ({
      id: index,
      idleSinceMs: now - minutes(120),
    }));
    expect(nextReclaimCheckAt({ sessions, settings: off, nowMs: now })).toBeNull();
  });

  it("waits for the next session to become reclaimable, then looks once a minute", () => {
    const pressureOnly = settings({ warmSessionLimit: null });
    expect(
      nextReclaimCheckAt({
        sessions: [
          { id: "busy", idleSinceMs: null },
          { id: "idle", idleSinceMs: now - minutes(10) },
        ],
        settings: pressureOnly,
        nowMs: now,
      }),
    ).toBe(now + minutes(20));
    expect(
      nextReclaimCheckAt({
        sessions: [{ id: "idle", idleSinceMs: now - minutes(45) }],
        settings: pressureOnly,
        nowMs: now,
      }),
    ).toBe(now + RECLAIM_CHECK_INTERVAL_MS);
    expect(
      nextReclaimCheckAt({
        sessions: [{ id: "busy", idleSinceMs: null }],
        settings: pressureOnly,
        nowMs: now,
      }),
    ).toBeNull();
  });

  it("looks for the limit only while it is exceeded", () => {
    const limitOnly = settings({ warmSessionLimit: 2, hibernateUnderMemoryPressure: false });
    const idle = (id: string) => ({ id, idleSinceMs: now - minutes(60) });
    expect(
      nextReclaimCheckAt({ sessions: [idle("a"), idle("b")], settings: limitOnly, nowMs: now }),
    ).toBeNull();
    expect(
      nextReclaimCheckAt({
        sessions: [idle("a"), idle("b"), idle("c")],
        settings: limitOnly,
        nowMs: now,
      }),
    ).toBe(now + RECLAIM_CHECK_INTERVAL_MS);
  });
});
