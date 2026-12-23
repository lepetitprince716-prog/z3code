import { FILE_PREVIEW_SCROLL_SCRIPT, readFilePreviewScroll } from "@t3tools/shared/htmlRender";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";

import { BrowserDocumentFrame } from "./BrowserDocumentFrame";

const onLoad = (script: string) => `<script>addEventListener("load",()=>${script})</script>`;
const pageUrl = (body: string) =>
  `data:text/html;base64,${btoa(`<div style="height:5000px">report</div>${body}${FILE_PREVIEW_SCROLL_SCRIPT}`)}`;
// This page scrolls itself, as a reader would.
const scrolledPage = pageUrl(onLoad("scrollTo(0,1200)"));

describe("BrowserDocumentFrame", () => {
  it.each([
    { label: "where the reader left the page", first: scrolledPage, restored: [1200] },
    {
      label: "at its top when a link had led the reader to another page",
      first: pageUrl(onLoad(`location.href=${JSON.stringify(scrolledPage)}`)),
      restored: [],
    },
  ])("opens the next revision $label", async ({ first, restored }) => {
    const second = pageUrl("");
    const reports: Array<{ source: MessageEventSource | null; y: number }> = [];
    const onMessage = (event: MessageEvent) => {
      const scroll = readFilePreviewScroll(event.data);
      if (scroll !== undefined) reports.push({ source: event.source, y: scroll.y });
    };
    window.addEventListener("message", onMessage);
    using _listener = { [Symbol.dispose]: () => window.removeEventListener("message", onMessage) };
    const frame = (revision: string, src: string) => (
      <div className="flex h-75 w-100 flex-col">
        <BrowserDocumentFrame
          src={src}
          title="Report"
          documentKey={`report:${revision}`}
          documentId="report"
        />
      </div>
    );
    await using screen = await render(frame("1", first));
    const iframes = () => Array.from(screen.container.querySelectorAll("iframe"));
    await vi.waitFor(() => expect(reports.map((report) => report.y)).toContain(1200));

    await screen.rerender(frame("2", second));
    await vi.waitFor(() => expect(iframes().map((element) => element.src)).toEqual([second]));
    const shown = iframes()[0]!.contentWindow;
    expect(
      reports.filter((report) => report.source === shown).map((report) => report.y),
      "the position the next revision had taken when it was uncovered",
    ).toEqual(restored);
  });
});
