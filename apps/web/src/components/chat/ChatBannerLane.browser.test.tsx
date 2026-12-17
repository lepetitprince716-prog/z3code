import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { ChatBannerLane } from "./ChatBannerLane";
import "~/index.css";

it("keeps the first message below a wrapped error and lets the user dismiss it", async () => {
  const threadId = ThreadId.make("test-thread");
  const clear = vi.fn();
  await using screen = await render(
    <div className="relative flex h-96 w-80 flex-col">
      <ChatBannerLane
        environmentId={EnvironmentId.make("test-environment")}
        providerStatus={null}
        providerStatusDismissalKey={null}
        onOpenProviderSetup={vi.fn()}
        threadId={threadId}
        threadError="The index is locked. Close the other build and try again."
        threadErrorClass={null}
        threadErrorCode={null}
        threadErrorBannerKey={null}
        setThreadError={clear}
        setThreadErrorBannerDismissTick={vi.fn()}
      />
      <div className="flex-1">Rebuild the search index</div>
    </div>,
    { router: false },
  );
  const alert = screen.getByRole("alert").element().getBoundingClientRect();
  const message = screen.getByText("Rebuild the search index").element().getBoundingClientRect();
  expect(message.top).toBeGreaterThanOrEqual(alert.bottom);
  await userEvent.click(screen.getByRole("button", { name: "Dismiss error" }));
  expect(clear).toHaveBeenCalledWith(threadId, null);
});
