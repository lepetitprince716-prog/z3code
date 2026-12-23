import { formatClaudeResumeCompactionQuestion } from "@t3tools/shared/claudeCompaction";
import { mFallback, type M } from "gt-i18n";
import { describe, expect, it } from "vite-plus/test";

import {
  providerStatusText,
  questionText,
  serverTextLabel,
  sideChatTitle,
} from "./contractLabels.ts";

/** Marks every sentence that went through the catalog, so text passed on as sent stands out. */
const translated = ((message: Parameters<M>[0]) => `<${mFallback(message)}>`) as M;

describe("providerStatusText", () => {
  it.each([
    ["Claude is disabled in z3code settings.", "<Claude is disabled in z3code settings.>"],
    [
      "Codex provider status has not been checked in this session yet.",
      "<Codex has not been checked yet.>",
    ],
    ["The Pi CLI has not been checked yet.", "<Pi CLI has not been checked yet.>"],
    [
      "Codex CLI is not signed in. Run `codex login`.",
      "<Codex CLI is not signed in. Run `codex login` in a terminal on this workstation, then try again.>",
    ],
    [
      "Could not start Codex CLI (`/opt/codex`). Check the configured binary path.",
      "<Couldn't start Codex CLI (`/opt/codex`). Check the configured binary path.>",
    ],
    [
      'Codex CLI is not signed in. Run `codex login` with CODEX_HOME set to "/srv/codex".',
      '<Codex CLI is not signed in. Run `codex login` in a terminal on this workstation with CODEX_HOME set to "/srv/codex", then try again.>',
    ],
  ])("translates the server's sentence %s", (sent, shown) => {
    expect(providerStatusText(sent, translated)).toBe(shown);
  });

  it("keeps what a provider says", () => {
    const own = "Quota exhausted for project 12.";
    expect(providerStatusText(own, translated)).toBe(own);
  });
});

describe("questionText", () => {
  it("translates only the server's own resume question", () => {
    const question = formatClaudeResumeCompactionQuestion({
      ageMinutes: 125,
      estimatedTokens: 250_000,
    });
    const resume = questionText(question, translated);
    expect(resume.question).toBe(`<${question.replace("2h 5m", "<2h 5m>")}>`);
    expect(resume.label("Keep full history")).toBe("<Keep full history>");

    const agent = questionText("Which history should I keep?", translated);
    expect(agent.question).toBe("Which history should I keep?");
    expect(agent.label("Keep full history")).toBe("Keep full history");
  });
});

it("translates the server's own notices and keeps an agent's words", () => {
  const resumed = "z3code restarted and resumed this turn";
  expect(serverTextLabel(resumed, translated)).toBe(`<${resumed}>`);
  expect(serverTextLabel("Nightly build finished", translated)).toBe("Nightly build finished");
});

it("translates a side chat's first title and keeps a named one", () => {
  expect(sideChatTitle("Side chat", translated)).toBe("<Side chat>");
  expect(sideChatTitle("Check the lock file", translated)).toBe("Check the lock file");
});
