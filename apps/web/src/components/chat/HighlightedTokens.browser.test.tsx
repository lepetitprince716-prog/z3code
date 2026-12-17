import { Suspense } from "react";
import { expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";
import { getSyntaxHighlighterPromise } from "../../lib/syntaxHighlighting";
import { HighlightedTokens } from "./HighlightedTokens";

const parser = vi.hoisted(() => ({ requested: false, loaded: Promise.withResolvers<void>() }));
vi.mock(import("@t3tools/client-runtime/work-log/embedded-scripts"), async (original) => {
  parser.requested = true;
  const scripts = await original();
  parser.loaded.resolve();
  return scripts;
});

it("loads the embedded script parser for shell commands but not JSON", async () => {
  const view = (language: string, code: string) => (
    <Suspense fallback={null}>
      <HighlightedTokens code={code} language={language} theme="light" />
    </Suspense>
  );
  await getSyntaxHighlighterPromise("json");
  await using screen = await render(view("json", "[42]"), { router: false });
  await vi.waitFor(() => expect(screen.container.textContent).toBe("[42]"));
  expect(parser.requested).toBe(false);

  const command = "python3 -c 'print(42)'";
  await Promise.all([
    getSyntaxHighlighterPromise("shellscript"),
    getSyntaxHighlighterPromise("python"),
  ]);
  await screen.rerender(view("shellscript", command));
  await act(() => parser.loaded.promise);
  await vi.waitFor(() => expect(screen.container.textContent).toBe(command));
  expect(
    [...screen.container.querySelectorAll("span")].some((span) => span.textContent === "42"),
  ).toBe(true);
});
