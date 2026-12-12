import { createFileRoute } from "@tanstack/react-router";

import { NetworkSettingsPanel } from "../components/settings/NetworkSettings";

export const Route = createFileRoute("/_chat/settings/network")({
  component: NetworkSettingsPanel,
});
