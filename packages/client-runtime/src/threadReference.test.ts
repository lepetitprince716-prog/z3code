import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import {
  decodeComposerContextFragment,
  encodeComposerContextFragment,
} from "@t3tools/shared/composerContextClipboard";
import { threadLinkContextReferences } from "@t3tools/shared/composerContextReferences";
import { describe, expect, it } from "vite-plus/test";

import { threadChipCopyTarget } from "./threadReference.ts";

const thread = {
  threadRef: { environmentId: EnvironmentId.make("env-1"), threadId: ThreadId.make("thread-1") },
  title: "Fix the login flow",
  origin: "https://workstation.example.test",
};

describe("threadChipCopyTarget", () => {
  it("copies a thread chip that pastes back as the same thread on its machine", () => {
    const target = threadChipCopyTarget(thread.threadRef, thread.title, thread.origin);

    expect(target).toMatchObject({
      kind: "thread",
      description: "Fix the login flow",
      successTitle: "Thread copied",
    });
    const pasted = decodeComposerContextFragment(encodeComposerContextFragment(target.fragment!));
    expect(pasted).toEqual({
      version: 1,
      source: { environmentId: "env-1", threadPageUrl: target.value },
      records: [
        expect.objectContaining({
          kind: "thread",
          environmentId: "env-1",
          threadId: "thread-1",
          title: "Fix the login flow",
        }),
      ],
    });
    expect(target.value).toBe("https://workstation.example.test/threads/env-1/thread-1");
    expect(
      threadLinkContextReferences(target.value, pasted!.records, () => undefined, undefined, {
        href: pasted!.source.threadPageUrl!,
        ref: thread.threadRef,
      }),
    ).toEqual({
      text: `[Fix the login flow](t3-context://v1/thread/${pasted!.records[0]!.contextId})`,
      records: pasted!.records,
    });
  });
});
