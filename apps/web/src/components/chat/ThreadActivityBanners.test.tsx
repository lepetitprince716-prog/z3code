import { ThreadId } from "@t3tools/contracts";
import type { ReactElement } from "react";
import { describe, expect, it } from "vite-plus/test";

import { browserWaitNowItem } from "./ThreadActivityBanners";

describe("browserWaitNowItem", () => {
  const sent: Array<string> = [];
  const item = (remoteWorkstation: string | null, continueDisabled = false) =>
    browserWaitNowItem({
      threadId: ThreadId.make("thread-browser"),
      remoteWorkstation,
      continueDisabled,
      onSendCommand: async (text) => void sent.push(text),
    });

  it("continues on the workstation itself by sending the agent one message", () => {
    sent.length = 0;
    const action = item(null).actions as ReactElement<{
      readonly disabled: boolean;
      readonly onClick: () => void;
    }>;
    expect(action.props.disabled).toBe(false);
    action.props.onClick();
    expect(sent).toEqual(["I'm done in ego lite. Take the task space back and continue."]);
    expect((item(null, true).actions as ReactElement<{ disabled: boolean }>).props.disabled).toBe(
      true,
    );
  });

  it("only says where it waits when seen from another machine", () => {
    expect(item("Studio").actions).toBeUndefined();
    expect(item("Studio").id).toBe(item(null).id);
  });
});
