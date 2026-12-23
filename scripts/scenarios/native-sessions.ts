import type { Screen } from "e2e";

import type { T3 } from "./t3.ts";

/**
 * Opens a local agent's settings and lists its native sessions. The server learns what an agent can
 * do from its first session and never starts one to ask, so a turn runs before the list is offered.
 */
export async function listNativeSessions(
  t3: T3,
  screen: Screen,
  agent: { readonly project: string; readonly instanceId: string },
) {
  await t3.thread({
    project: agent.project,
    title: "First conversation",
    messages: ["Start"],
    provider: agent.instanceId,
    model: "default",
  });
  await t3.open(`/settings/providers?instanceId=${agent.instanceId}`);
  await screen.getByRole("button", "List sessions", { exact: true }).tap();
}
