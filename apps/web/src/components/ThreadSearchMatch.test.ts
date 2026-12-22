import { expect, it } from "vite-plus/test";

import { leadingExcerpt } from "./ThreadSearchMatch";

it("starts a long excerpt shortly before its match, on a word", () => {
  const text = "The export now streams its rows, so a large file no longer times out";
  const cut = leadingExcerpt(text, text.indexOf("file"));
  expect(cut).toBe("…rows, so a large file no longer times out");
  expect(leadingExcerpt(text, text.indexOf("streams"))).toBe(text);
  // No spaces to cut at.
  const chinese = "导出改成流式以后大文件不再超时也不会一次性读进内存里面去了";
  expect(leadingExcerpt(chinese, chinese.indexOf("内存"))).toMatch(/^….{20}内存/u);
});

it("keeps the emoji at the start of a cut excerpt whole", () => {
  const text = `x${"👩‍💻".repeat(6)}--needle`;
  expect(leadingExcerpt(text, text.indexOf("needle"))).toBe(`…${"👩‍💻".repeat(4)}--needle`);
});
