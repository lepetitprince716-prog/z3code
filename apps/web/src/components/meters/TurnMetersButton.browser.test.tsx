import { EnvironmentId, EMPTY_TURN_METERS, RunId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const query = vi.hoisted(() => ({ data: null as unknown }));

vi.mock(import("../../state/query"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentQuery: (() => query) as never,
}));

import { render } from "../../../test/render";
import { TurnMetersButton } from "./TurnMetersButton";

it("opens an answer's token counts from its duration", async () => {
  query.data = {
    meters: {
      ...EMPTY_TURN_METERS,
      turns: 1,
      reportedTurns: 1,
      inputTokens: 48_210,
      outputTokens: 1_920,
      cacheReadTokens: 41_600,
      cacheReadInputTokens: 48_210,
      firstTokenTurns: 1,
      firstTokenMs: 1_400,
      streamedOutputTokens: 1_920,
      streamingMs: 24_000,
    },
    settled: true,
    network: null,
  };
  await using screen = await render(
    <div className="p-40 text-xs">
      <TurnMetersButton
        environmentId={EnvironmentId.make("environment:test")}
        threadId={ThreadId.make("thread:test")}
        runId={RunId.make("run:test")}
        durationMs={31_000}
      />
    </div>,
  );

  await screen.getByRole("button", { name: "took 31s · 1.4 s to first token" }).click();
  const details = page.getByRole("dialog");
  await expect.element(details).toBeVisible();
  await expect
    .element(details)
    .toHaveTextContent("Input48,210Cache read41,600Output1,920Cache hit86%Output speed80 tokens/s");
});
