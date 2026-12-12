import { describe, expect, it } from "vite-plus/test";

import {
  T3_MCP_TOOL_NAMES,
  resolveT3McpSummaryAction,
  resolveT3McpToolPresentation,
} from "./t3McpToolPresentation.ts";

describe("resolveT3McpToolPresentation", () => {
  it("recognizes every z3code tool across provider prefixes and completion suffixes", () => {
    for (const tool of T3_MCP_TOOL_NAMES) {
      const presentation = resolveT3McpToolPresentation(tool);
      for (const prefix of [
        "mcp__z3code__",
        "mcp__z3code_direct__",
        "z3code-direct.",
        "mcp__t3-code__",
        "mcp__t3_code__",
        "mcp__t3code__",
        "T3-code.",
        "z3code.",
        "t3-code-direct.",
        "mcp__t3_code_direct__",
        "t3_code/",
        "t3code:",
        "mcp_t3-code_",
        "z3code ",
        "t3-code · ",
      ]) {
        expect(resolveT3McpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(
          presentation,
        );
      }
      expect(resolveT3McpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();
    }
  });

  it("renders calls stored before the server and tool names changed", () => {
    const current = resolveT3McpToolPresentation("mcp__z3code__thread_read");
    expect(current).not.toBeNull();
    expect(resolveT3McpToolPresentation("mcp__t3-code__t3_thread_read")).toEqual(current);
    expect(resolveT3McpToolPresentation("t3-code-direct.t3_thread_read")).toEqual(current);
    expect(resolveT3McpToolPresentation("t3_thread_read")).toEqual(current);
  });
});

describe("resolveT3McpSummaryAction", () => {
  it("summarizes an action tool by the action each call ran", () => {
    expect(resolveT3McpSummaryAction("mcp__t3-code__queue", { action: "list" })).toBe("queue-list");
    expect(resolveT3McpSummaryAction("queue", { action: "edit" })).toBe("queue-edit");
    expect(resolveT3McpSummaryAction("thread_transfer", { action: "status" })).toBe(
      "thread-transfers",
    );
    expect(resolveT3McpSummaryAction("thread_configure", {})).toBe("thread-configuration");
    expect(resolveT3McpSummaryAction("schedule_task", { scheduledTaskId: "task-1" })).toBe(
      "schedule-update",
    );
    expect(resolveT3McpSummaryAction("delegate_task", { task: "x" })).toBe("delegate");
  });
});
