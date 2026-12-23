import { createFileRoute } from "@tanstack/react-router";

import { ModalRouteErrorView } from "../components/RouteErrorView";
import { UsagePage } from "../components/usage/UsagePage";

export const Route = createFileRoute("/_chat/usage")({
  component: UsagePage,
  errorComponent: ModalRouteErrorView,
  // The error page has to be there when a chunk is not.
  codeSplitGroupings: [["component"]],
});
