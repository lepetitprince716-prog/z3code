import { assert, describe, it } from "@effect/vitest";

import { t3AcpPromptWithInstructions } from "./orchestrationInstructions.ts";

describe("z3code orchestration instructions", () => {
  it("reach ACP agents again only when their state changes", () => {
    const state = { interactionMode: "default", hasT3Mcp: true } as const;
    assert.equal(
      t3AcpPromptWithInstructions({ prompt: "Again.", state, previousState: state }),
      "Again.",
    );
    const planned = t3AcpPromptWithInstructions({
      prompt: "Hi.",
      state: { ...state, interactionMode: "plan" },
      previousState: state,
    });
    assert.include(planned, "## z3code interaction mode: Plan");
    const withProxy = t3AcpPromptWithInstructions({
      prompt: "Render a chart.",
      state: { ...state, toolExposure: "deferred-proxy" },
    });
    assert.include(withProxy, "including `delegate_task`");
    assert.include(withProxy, "tool_call({ name, arguments })");
    assert.notInclude(t3AcpPromptWithInstructions({ prompt: "Hi.", state }), "tool_call(");
  });
});
