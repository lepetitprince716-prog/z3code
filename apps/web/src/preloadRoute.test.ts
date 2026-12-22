import { expect, it } from "vite-plus/test";

import { staticScripts, type BuiltChunk } from "../vite/preloadRoute";

const chunk = (
  fileName: string,
  facadeModuleId: string | null,
  imports: readonly string[],
): BuiltChunk => ({ type: "chunk", fileName, facadeModuleId, imports });

it("lists what the app and a route import, each file once and without what they load later", () => {
  const bundle = {
    "app.js": chunk("app.js", "/web/src/main.tsx", ["react.js"]),
    "react.js": chunk("react.js", null, []),
    "chat.js": chunk("chat.js", "/web/src/routes/_chat.tsx?split", ["app.js", "timeline.js"]),
    "timeline.js": chunk("timeline.js", null, ["react.js"]),
    "terminal.js": chunk("terminal.js", "/web/src/terminal.tsx", []),
    "app.css": { type: "asset" },
  } as const;
  expect(staticScripts(bundle, ["/src/main.tsx", "/src/routes/_chat.tsx?split"])).toEqual([
    "app.js",
    "react.js",
    "chat.js",
    "timeline.js",
  ]);
  expect(() => staticScripts(bundle, ["/src/routes/moved.tsx"])).toThrow("/src/routes/moved.tsx");
});
