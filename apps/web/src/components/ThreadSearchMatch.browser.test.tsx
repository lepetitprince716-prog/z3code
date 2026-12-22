import { expect, it } from "vite-plus/test";

import "~/index.css";

import { render } from "../../test/render";
import { SidebarRowTitle } from "./sidebar/SidebarRowParts";
import { ThreadSearchMatchExcerpt } from "./ThreadSearchMatch";

const CHINESE = "订单导出一多就超时。改成流式导出，别一次性读进内存，改完跑测试并对比内存。";
const ENGLISH = "Also touched:\n- src/routes/export.ts no longer sends a length";

// The room beside the longest state in the narrowest list, the default list, and the palette.
it.each([
  { query: "内存", snippet: CHINESE, width: 74 },
  { query: "内存", snippet: CHINESE, width: 150 },
  { query: "内存", snippet: CHINESE, width: 620 },
  { query: "export", snippet: ENGLISH, width: 74 },
  { query: "export", snippet: ENGLISH, width: 150 },
  { query: "export", snippet: ENGLISH, width: 620 },
])("shows the searched word $query in $width px", async ({ query, snippet, width }) => {
  await using screen = await render(
    <div className="flex" style={{ width }}>
      <ThreadSearchMatchExcerpt match={{ source: "user", snippet, query }} />
    </div>,
    { router: false },
  );
  const row = screen.container.firstElementChild!.getBoundingClientRect();
  const mark = screen.container.querySelector("mark")!;
  expect(mark.textContent).toBe(query);
  const { left, right } = mark.getBoundingClientRect();
  expect(left).toBeGreaterThanOrEqual(row.left);
  expect(right).toBeLessThanOrEqual(row.right);
});

it("keeps the spaces around the match, and says who wrote it where there is room", async () => {
  const match = { source: "assistant", snippet: "then ts export function step", query: "export" };
  await using screen = await render(
    <div className="flex" style={{ width: 620 }}>
      <ThreadSearchMatchExcerpt match={{ ...match, source: "assistant" }} />
    </div>,
    { router: false },
  );
  expect(screen.container.innerText.replaceAll("\n", "")).toBe(
    "Agent: then ts export function step",
  );
  const gap = (selector: string) => screen.container.querySelector(selector)!;
  const mark = gap("mark").getBoundingClientRect();
  const lead = gap("bdi").getBoundingClientRect();
  expect(mark.left - lead.right).toBeLessThan(1);
  expect(lead.width).toBeGreaterThan(40);
});

it("gives a title the lines its match needs", async () => {
  const title = "Make the dashboard usable from the keyboard";
  const start = title.indexOf("keyboard");
  await using screen = await render(
    <div className="flex" style={{ width: 168 }}>
      <SidebarRowTitle
        title={title}
        emphasized
        open={false}
        matches={[{ start, end: title.length }]}
      />
    </div>,
    { router: false },
  );
  const row = screen.container.firstElementChild!.getBoundingClientRect();
  const mark = screen.container.querySelector("mark")!.getBoundingClientRect();
  expect(mark.right).toBeLessThanOrEqual(row.right);
  expect(mark.bottom).toBeLessThanOrEqual(row.bottom);
});
