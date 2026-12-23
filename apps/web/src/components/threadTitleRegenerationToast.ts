import { serverFailureText, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { ThreadTitleRegenerationOutcome } from "@t3tools/contracts";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { msg, plural, part } from "gt-react";

import { m } from "../i18n/messages";
import { stackedThreadToast } from "./ui/toast";

type TitleRegenerationResult = AtomCommandResult<ThreadTitleRegenerationOutcome | null, unknown>;

function failureMessage(result: TitleRegenerationResult): string | null {
  if (result._tag === "Failure") {
    if (isAtomCommandInterrupted(result)) return null;
    const error = squashAtomCommandFailure(result);
    return thrownErrorMessage(error, m) ?? m(msg("An error occurred."));
  }
  if (result.value?.status !== "failed") return null;
  const { message } = result.value;
  return message ? serverFailureText(message, m) : m(msg("Title generation failed."));
}

function isKept(result: TitleRegenerationResult): boolean {
  return result._tag === "Success" && result.value?.status === "unchanged";
}

export function titleRegenerationToast(results: ReadonlyArray<TitleRegenerationResult>) {
  const failures = results.flatMap((result) => {
    const message = failureMessage(result);
    return message === null ? [] : [message];
  });
  if (failures.length > 0) {
    return stackedThreadToast({
      type: "error",
      title:
        results.length === 1
          ? m(msg("Couldn't regenerate thread title"))
          : m(
              msg`${plural(
                { total: results.length },
                {
                  one: part`Couldn't regenerate ${{ failed: failures.length }} of ${{ total: results.length }} thread titles`,
                  other: part`Couldn't regenerate ${{ failed: failures.length }} of ${{ total: results.length }} thread titles`,
                },
              )}`,
            ),
      description: failures[0],
    });
  }
  const kept = results.filter(isKept).length;
  if (kept === 0) return null;
  if (results.length === 1) {
    return stackedThreadToast({
      type: "info",
      title: m(msg("Title kept")),
      description: m(msg("The current title already fits this thread.")),
    });
  }
  return stackedThreadToast({
    type: "info",
    title:
      kept === results.length
        ? m(msg("Titles kept"))
        : m(
            msg`${plural(
              { total: results.length },
              {
                one: part`Kept ${{ kept }} of ${{ total: results.length }} titles`,
                other: part`Kept ${{ kept }} of ${{ total: results.length }} titles`,
              },
            )}`,
          ),
    description:
      kept === results.length
        ? m(msg("The current titles already fit these threads."))
        : m(msg("Those titles already fit their threads.")),
  });
}
