import { assert, it } from "@effect/vitest";

import { settledThinkingParagraphs } from "./thinkingTranslation.ts";

it("settles a streaming paragraph only once a blank line follows it", () => {
  assert.deepStrictEqual(settledThinkingParagraphs("One.\n\nTwo is still", true), ["One."]);
  assert.deepStrictEqual(settledThinkingParagraphs("One.\n\nTwo.\n\n", true), ["One.", "Two."]);
  assert.deepStrictEqual(settledThinkingParagraphs("One.\n\nTwo.", false), ["One.", "Two."]);
});

it("keeps a fenced block with blank lines in one paragraph", () => {
  const fence = "```ts\nconst a = 1;\n\nconst b = 2;\n```";
  assert.deepStrictEqual(settledThinkingParagraphs(`Look:\n\n${fence}\n\nDone.`, false), [
    "Look:",
    fence,
    "Done.",
  ]);
  assert.deepStrictEqual(settledThinkingParagraphs("Look:\n\n```ts\nconst a = 1;\n\n", true), [
    "Look:",
  ]);
});
