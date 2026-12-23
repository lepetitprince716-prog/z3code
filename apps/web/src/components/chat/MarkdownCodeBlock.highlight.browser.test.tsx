import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";
import "../../index.css";

import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import ChatMarkdown from "../ChatMarkdown";

/** Holds the highlighter of each language back until a test releases it. */
const held = vi.hoisted(() => new Map<string, () => void>());
vi.mock(import("../../lib/syntaxHighlighting"), async (original) => {
  const actual = await original();
  const promises = new Map<string, ReturnType<typeof actual.getSyntaxHighlighterPromise>>();
  return {
    ...actual,
    getSyntaxHighlighterPromise: (language: string) => {
      let promise = promises.get(language);
      if (!promise) {
        promise = new Promise<void>((resolve) => held.set(language, resolve)).then(() =>
          actual.getSyntaxHighlighterPromise(language),
        );
        promises.set(language, promise);
      }
      return promise;
    },
  };
});

const LONG_LINE = `const label = "${"a long line that has to wrap or scroll ".repeat(8)}";`;
const CODE = `function add(a: number, b: number) {\n\treturn a + b; // 两个数\n}\n\n${LONG_LINE}\n`;
const fence = (language: string) => `\`\`\`${language}\n${CODE}\`\`\``;

/** Where every character of the code is, with the boxes around them. */
function layout(container: HTMLElement) {
  const pre = container.querySelector("pre")!;
  const frame = container.querySelector(".chat-markdown-codeblock")!;
  const points: { x: number; y: number }[] = [];
  let text = "";
  const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text; node; node = walker.nextNode() as Text) {
    for (let index = 0; index < node.data.length; index += 1) {
      if (/\s/.test(node.data[index]!)) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      const { x, y } = range.getBoundingClientRect();
      text += node.data[index];
      points.push({ x, y });
    }
  }
  return { text, points, height: frame.getBoundingClientRect().height };
}

// Each case has its own language, so none finds a highlighter or colors another one loaded.
it.each([
  { name: "wrapped", language: "ts", wordWrap: true, props: {} },
  { name: "scrolling", language: "tsx", wordWrap: false, props: {} },
  { name: "streaming", language: "js", wordWrap: true, props: { isStreaming: true } },
  { name: "listed", language: "jsx", wordWrap: true, props: {} },
  { name: "sent", language: "mts", wordWrap: true, props: { userMessage: true } },
])("shows $name code before its colors, which then move nothing", async (scenario) => {
  const { language, props, wordWrap } = scenario;
  const previousSettings = getClientSettings();
  onTestFinished(() => __setClientSettingsForTests(previousSettings));
  __setClientSettingsForTests({ ...previousSettings, wordWrap });
  const container = document.createElement("div");
  container.style.width = "640px";
  const code = fence(language);
  await using screen = await render(
    <ChatMarkdown
      cwd="/tmp/project"
      text={scenario.name === "listed" ? `- Step\n\n  ${code.replaceAll("\n", "\n  ")}` : code}
      {...props}
    />,
    { container },
  );
  expect(screen.container.querySelector(".chat-markdown-shiki")).toBeNull();
  await expect.element(screen.container.querySelector<HTMLElement>("pre code")).toBeVisible();
  const plain = layout(screen.container);

  await act(async () => held.get(language)!());
  await vi.waitFor(() =>
    expect(screen.container.querySelector(".chat-markdown-shiki span")).not.toBeNull(),
  );
  const colored = screen.container.querySelector(".chat-markdown-shiki")!;
  expect(getComputedStyle(colored).opacity).toBe("1");
  const { text, points, height } = layout(screen.container);
  expect({ text, height }).toEqual({ text: plain.text, height: plain.height });
  const moved = points.map(({ x, y }, index) =>
    Math.hypot(x - plain.points[index]!.x, y - plain.points[index]!.y),
  );
  // Each colored span starts on a fraction of a pixel, which adds up along a line of 300 characters.
  expect(Math.max(...moved)).toBeLessThan(1.5);
});
