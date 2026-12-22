import { ProviderDriverKind } from "@t3tools/contracts";
import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { UsageChart, UsageLegend } from "./UsageChart";
import { usageProviderTones, type UsageProviderRef } from "./usageProviders";

const provider = (key: string, label: string): UsageProviderRef => ({
  key,
  label,
  driverKind: ProviderDriverKind.make(key),
});
const providers = [provider("codex", "Codex"), provider("claude", "Claude")];
const values = new Map([
  ["Mon", new Map([["codex", 4]])],
  [
    "Wed",
    new Map([
      ["codex", 2],
      ["claude", 6],
    ]),
  ],
]);

function Chart() {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const tones = usageProviderTones(providers);
  return (
    <>
      <UsageLegend
        providers={providers}
        tones={tones}
        hidden={hidden}
        valueOf={() => "6"}
        onToggle={({ key }) => setHidden(new Set(hidden.has(key) ? [] : [key]))}
      />
      <UsageChart
        label="Turns"
        providers={providers.filter(({ key }) => !hidden.has(key))}
        tones={tones}
        periods={["Mon", "Tue", "Wed"]}
        values={values}
        format={String}
        formatPeriod={(period) => period}
        minStep={1}
      />
    </>
  );
}

it("reads each period from the keyboard and leaves a hidden agent out", async () => {
  await using screen = await render(<Chart />);
  const chart = screen.getByRole("slider", { name: "Turns" });
  const readout = () => chart.element().getAttribute("aria-valuetext");

  await userEvent.tab();
  await userEvent.tab();
  await userEvent.tab();
  await expect.element(chart).toHaveFocus();
  await expect.poll(readout).toBe("Wed, Codex 2, Claude 6, Total 8");
  await userEvent.keyboard("{ArrowLeft}");
  await expect.poll(readout).toBe("Tue, Total 0");
  await userEvent.keyboard("{Home}");
  await expect.poll(readout).toBe("Mon, Codex 4");

  const claude = screen.getByRole("button", { name: /Claude/ });
  await claude.click();
  await expect.element(claude).toHaveAttribute("aria-pressed", "false");
  await expect.element(claude).not.toHaveTextContent("6");
  (chart.element() as HTMLElement).focus();
  await userEvent.keyboard("{End}");
  await expect.poll(readout).toBe("Wed, Codex 2");
});
