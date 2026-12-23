import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import { expect, it } from "vite-plus/test";

import { routeTree } from "../routeTree.gen";

const router = createRouter({ routeTree, history: createMemoryHistory() } as never);
const matched = (path: string) =>
  router.getMatchedRoutes(path).matchedRoutes.map((route) => route.fullPath);

it("keeps an unknown settings section in Settings instead of opening it as a thread", () => {
  expect(matched("/settings/nothing-here")).toContain("/settings/$");
  expect(matched("/settings/diagnostics").at(-1)).toBe("/settings/diagnostics");
  expect(matched("/studio/thread-1").at(-1)).toBe("/$environmentId/$threadId");
});
