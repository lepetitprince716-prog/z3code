import { expect, it } from "vite-plus/test";

import { excerptLead } from "./ThreadSearchMatch";

const leadTo = (text: string, match: string) => excerptLead(text.slice(0, text.indexOf(match)));

it("keeps a few words before the match, measured by the room they take", () => {
  const english = "The export now streams its rows, so a large file no longer times out";
  expect(leadTo(english, "file")).toBe("…so a large ");
  expect(leadTo(english, "now")).toBe("The export ");
  // A Chinese character takes the room of two letters, and no space says where a word starts.
  const chinese = "导出改成流式以后，大文件不再超时，也不会一次性读进内存里面去了";
  expect(leadTo(chinese, "内存")).toBe("…一次性读进");
  expect(leadTo(chinese, "改成")).toBe("导出");
});

it("never starts inside a joined emoji", () => {
  expect(leadTo(`x${"👩‍💻".repeat(6)} ok needle`, "needle")).toBe("…ok ");
});
