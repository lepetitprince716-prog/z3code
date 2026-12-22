/// <reference lib="dom" />
import type { Browser } from "@e2e-dev/web";

/** Sets `data-ref-refresh="done"` on the page once a branch list read past the server's cache. */
export async function markRefRefresh(browser: Browser) {
  await browser.addInitScript(() => {
    const refreshRequests = new Set<string>();
    const watched = new WeakSet<WebSocket>();
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (typeof data === "string") {
        for (const request of [JSON.parse(data)].flat()) {
          if (request?.tag === "vcs.listRefs" && request.payload?.refresh === true) {
            refreshRequests.add(String(request.id));
          }
        }
      }
      if (!watched.has(this)) {
        watched.add(this);
        this.addEventListener("message", (event) => {
          if (typeof event.data !== "string") return;
          for (const response of [JSON.parse(event.data)].flat()) {
            if (
              response?._tag === "Exit" &&
              response.exit?._tag === "Success" &&
              refreshRequests.has(String(response.requestId))
            ) {
              document.documentElement.dataset.refRefresh = "done";
            }
          }
        });
      }
      return send.call(this, data);
    };
  });
}
