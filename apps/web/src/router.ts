import { createRouter, RouterHistory } from "@tanstack/react-router";

import { settingsSlideViewTransition } from "./components/settings/settingsSlide";
import { observeNavigationBlockers } from "./lib/navigationBlockers";
import { routeTree } from "./routeTree.gen";

export function getRouter(history: RouterHistory) {
  return createRouter({
    routeTree,
    history: observeNavigationBlockers(history),
    context: {},
    defaultPreload: "intent",
    defaultViewTransition: settingsSlideViewTransition(),
    // A nested route would show an unknown address as bare text in its own outlet.
    notFoundMode: "root",
  });
}

export type AppRouter = ReturnType<typeof getRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}
