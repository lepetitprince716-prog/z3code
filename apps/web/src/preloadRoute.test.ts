import { expect, it } from "vite-plus/test";

import { preloadTags } from "../vite/preloadRoute";
import { ROUTE_SCRIPTS_ID } from "./lib/routeScripts";

const chunk = (fileName: string, facadeModuleId: string | null, imports: readonly string[]) =>
  ({ type: "chunk", fileName, facadeModuleId, imports }) as const;

it("announces the app's scripts and only lists what the route needs beyond them", () => {
  const bundle = {
    "app.js": chunk("app.js", "/web/src/main.tsx", ["react.js"]),
    "react.js": chunk("react.js", null, []),
    "chat.js": chunk("chat.js", "/web/src/routes/_chat.tsx?split", ["app.js", "timeline.js"]),
    "timeline.js": chunk("timeline.js", null, ["react.js"]),
    "terminal.js": chunk("terminal.js", "/web/src/terminal.tsx", []),
    "app.css": { type: "asset" },
  } as const;
  const link = (href: string) =>
    expect.objectContaining({
      tag: "link",
      attrs: { rel: "modulepreload", crossorigin: true, href },
    });
  expect(preloadTags(bundle, "/", "/src/main.tsx", "/src/routes/_chat.tsx?split")).toEqual([
    link("/app.js"),
    link("/react.js"),
    expect.objectContaining({
      tag: "template",
      attrs: { id: ROUTE_SCRIPTS_ID },
      children: [link("/chat.js"), link("/timeline.js")],
    }),
  ]);
  expect(() => preloadTags(bundle, "/", "/src/main.tsx", "/src/routes/moved.tsx")).toThrow(
    "/src/routes/moved.tsx",
  );
});
