import { UsageDay } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { usageSummaryInput } from "./usage.ts";

it("applies only the model filter configured for the environment", () => {
  const input = {
    sinceDay: UsageDay.make("2026-09-05"),
    untilDay: UsageDay.make("2026-09-05"),
    timeZone: "UTC",
  };
  const modelFilter = { include: [{ provider: "claude" as const, model: "orbit-1" }] };
  expect(usageSummaryInput(input, modelFilter)).toEqual({ ...input, modelFilter });
  expect(usageSummaryInput(input, undefined)).toEqual(input);
});
