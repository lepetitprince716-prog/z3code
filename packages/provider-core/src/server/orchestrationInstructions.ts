import type { ProviderInteractionMode } from "@t3tools/contracts";
import type { McpToolExposureMode } from "./mcpSession.ts";

export const t3CodeOrchestrationSections = (nativeSubagents = true): ReadonlyArray<string> => [
  `## z3code orchestration

${
  nativeSubagents
    ? `Use \`delegate_task\` for a different provider, custom settings, a background agent or a separate checkout (isolation:"worktree"). Otherwise use a native foreground subagent.`
    : `Use \`delegate_task\` for subagents. Set isolation:"worktree" for a separate checkout.`
} Check \`orchestrator_capabilities\` first. Honor the requested model and target.options. For another workstation use \`environment_links\` then target.environmentId. Follow next without polling. Cancel unwanted delegates with \`task_cancel\`. Children delegate only if asked.
Use \`thread_launch\` for a new top-level thread, not a delegate. Refer to threads by their link. If provided, use tool_search then tool_call for unlisted tools.
For web tasks read \`browser_guide\` before using \`browser\`.
Stop children you no longer need with \`processes\`. Use \`job_start\` to outlive this session; exit wakes you. \`job_stop\` stops a job.`,
];

export const T3_CODE_ORCHESTRATION_INSTRUCTIONS = `

${t3CodeOrchestrationSections().join("\n\n")}
`;

const T3_CODE_ACP_DEFERRED_PROXY_INSTRUCTIONS =
  "Find tools (including `delegate_task` if absent) with `tool_search`; use `tool_call({ name, arguments })` for any not listed directly.";

// ACP only: some ACP agents accept the injected MCP server but never expose
// its tools, so they need the terminal transport other harnesses never use.
const T3_CODE_ACP_MCP_FALLBACK_INSTRUCTIONS = `ACP fallback: if the z3code tools are absent and \`Z3CODE_ACP_MCP_NODE\` is present, call them through the terminal: \`"$Z3CODE_ACP_MCP_NODE" \${Z3CODE_ACP_MCP_ENTRYPOINT:+"$Z3CODE_ACP_MCP_ENTRYPOINT"} acp-mcp-call orchestrator_capabilities '{}'\` (\`Z3CODE_ACP_MCP_ENTRYPOINT\` is unset for a standalone executable). On Windows, run \`Z3CODE_ACP_MCP_CALL\` instead and pipe the JSON to stdin, as in PowerShell \`'{}' | & $env:Z3CODE_ACP_MCP_CALL orchestrator_capabilities -\`, writing non-ASCII characters as \`\\uXXXX\` escapes.`;

const T3_CODE_ACP_DEFAULT_MODE_INSTRUCTIONS = `## z3code interaction mode: Default

Act on reasonable assumptions. Ask only for decisions that affect the result.`;

const T3_CODE_ACP_PLAN_MODE_INSTRUCTIONS = `## z3code interaction mode: Plan

Investigate read-only. Ask about unresolved decisions, then give an implementation plan without making changes.`;

export interface T3AcpInstructionState {
  readonly interactionMode: ProviderInteractionMode;
  readonly hasT3Mcp: boolean;
  readonly toolExposure?: McpToolExposureMode | undefined;
}

/** ACP lacks system/developer fields; inject context on first prompt and tool/mode changes. */
export function t3AcpPromptWithInstructions(input: {
  readonly prompt: string;
  readonly state: T3AcpInstructionState;
  readonly previousState?: T3AcpInstructionState;
}): string {
  // Native slash commands must remain at the start of the prompt.
  if (input.prompt.trimStart().startsWith("/")) return input.prompt;
  if (
    input.previousState?.interactionMode === input.state.interactionMode &&
    input.previousState.hasT3Mcp === input.state.hasT3Mcp &&
    input.previousState.toolExposure === input.state.toolExposure
  ) {
    return input.prompt;
  }
  const instructions = [
    input.state.interactionMode === "plan"
      ? T3_CODE_ACP_PLAN_MODE_INSTRUCTIONS
      : T3_CODE_ACP_DEFAULT_MODE_INSTRUCTIONS,
    ...(input.state.hasT3Mcp
      ? [
          T3_CODE_ORCHESTRATION_INSTRUCTIONS.trim(),
          ...(input.state.toolExposure === "deferred-proxy"
            ? [T3_CODE_ACP_DEFERRED_PROXY_INSTRUCTIONS]
            : []),
          T3_CODE_ACP_MCP_FALLBACK_INSTRUCTIONS,
        ]
      : []),
  ];
  return `<z3code_instructions>\n${instructions.join("\n\n")}\n</z3code_instructions>\n\n<user_request>\n${input.prompt}\n</user_request>`;
}

export function t3OrchestrationSystemPrompt(hasT3Mcp: boolean): string | undefined {
  return hasT3Mcp ? T3_CODE_ORCHESTRATION_INSTRUCTIONS : undefined;
}
