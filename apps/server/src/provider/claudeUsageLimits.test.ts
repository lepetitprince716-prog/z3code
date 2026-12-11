import { describe, expect, it } from "vite-plus/test";

import { claudeRateLimitEventToUpdate } from "./claudeUsageLimits.ts";

describe("claudeRateLimitEventToUpdate", () => {
  it("scales the 0–1 utilization and epoch-second reset onto the weekly window", () => {
    expect(
      claudeRateLimitEventToUpdate({
        status: "allowed_warning",
        rateLimitType: "seven_day",
        utilization: 0.85,
        resetsAt: 1_784_000_000,
      }),
    ).toEqual({
      windows: [
        {
          id: "seven_day",
          kind: "weekly",
          label: "Weekly",
          usedPercent: 85,
          windowDurationMins: 10080,
          resetsAt: "2026-07-14T03:33:20.000Z",
        },
      ],
    });
  });
});
