import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { DailyTurnMeters, EMPTY_TURN_METERS, turnMeterRates } from "./meters.ts";

const decode = Schema.decodeUnknownSync(DailyTurnMeters);

describe("DailyTurnMeters", () => {
  it("reads the days of a server that sends no breakdown", () => {
    const answer = { days: [{ day: "2026-12-11", meters: { ...EMPTY_TURN_METERS, turns: 3 } }] };
    expect(decode(answer)).toEqual(answer);
  });
});

describe("turnMeterRates", () => {
  const firstToken = (firstTokenTurns: number, firstTokenMs: number) =>
    turnMeterRates({ ...EMPTY_TURN_METERS, turns: 4, firstTokenTurns, firstTokenMs })
      .timeToFirstTokenMs;

  it("has no first token time when no turn was timed or answers came all at once", () => {
    expect(firstToken(0, 0)).toBeNull();
    expect(firstToken(4, 160)).toBeNull();
    expect(firstToken(4, 200)).toBe(50);
  });
});
