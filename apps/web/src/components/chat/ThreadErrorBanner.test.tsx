import { RunId } from "@t3tools/contracts";
import { CHATGPT_WORKSPACE_USAGE_LIMIT_CODE } from "@t3tools/shared/usageLimits";
import { describe, expect, it } from "vite-plus/test";

import {
  dismissThreadErrorBannerForSession,
  getThreadErrorBannerKey,
  getThreadErrorBannerMessage,
  isThreadErrorBannerDismissedForSession,
  matchesInlineFailure,
  shouldShowThreadErrorBanner,
} from "./ThreadErrorBanner";

describe("getThreadErrorBannerMessage", () => {
  it("extracts a readable nested message without trimming its whitespace", () => {
    const message =
      "  This model is not supported with a ChatGPT account.\nChoose another model.  ";
    const error = ` \n${JSON.stringify({ error: { message, code: "unsupported_model" } })}\t `;

    expect(getThreadErrorBannerMessage(error)).toBe(message);
  });
});

describe("ThreadErrorBanner", () => {
  it("only deduplicates the same failed run's plain inline error", () => {
    const runId = RunId.make("failed-run");
    const message = "The provider stopped this turn.";
    const failure = { class: "provider_error", message, code: null, retryable: true } as const;
    const item = { runId, status: "failed", failure } as const;
    expect(matchesInlineFailure(message, runId, item)).toBe(true);
    expect(matchesInlineFailure(message, RunId.make("later-run"), item)).toBe(false);
    expect(matchesInlineFailure("Another error", runId, item)).toBe(false);
    expect(matchesInlineFailure(message, runId, { ...item, status: "completed" })).toBe(false);
    for (const special of [
      { ...failure, class: "usage_limit" as const },
      { ...failure, code: CHATGPT_WORKSPACE_USAGE_LIMIT_CODE },
      { ...failure, message: JSON.stringify({ error: { message } }) },
    ]) {
      expect(matchesInlineFailure(special.message, runId, { ...item, failure: special })).toBe(
        false,
      );
    }
  });

  it("reappears when a later run fails with the same error on the same thread", () => {
    const error = "Turn failed";
    const dismissedKey = getThreadErrorBannerKey("env:thread-c", error, "run-a");
    dismissThreadErrorBannerForSession(dismissedKey);
    const laterRunKey = getThreadErrorBannerKey("env:thread-c", error, "run-b");

    expect(isThreadErrorBannerDismissedForSession(dismissedKey)).toBe(true);
    expect(isThreadErrorBannerDismissedForSession(laterRunKey)).toBe(false);
    expect(
      shouldShowThreadErrorBanner(
        "env:thread-c",
        error,
        isThreadErrorBannerDismissedForSession(laterRunKey),
      ),
    ).toBe(true);
  });
});
