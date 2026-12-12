import type { V2TurnStartParams__AdditionalContextEntry } from "effect-codex-app-server/schema";
import { buildRuntimeInstructions } from "@t3tools/provider-core/server/runtimeInstructions";
import type { ProviderAdapterV2RuntimePolicy } from "@t3tools/provider-core/server/ProviderAdapter";

import { t3CodeOrchestrationSections } from "@t3tools/provider-core/server/orchestrationInstructions";

/** Codex silently truncates additionalContext values over 1,000 tokens, counted as UTF-8 bytes / 4. */
export const CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES = 4_000;

export interface CodexRuntimeInfo {
  readonly model: string;
  readonly modelName?: string | undefined;
  readonly reasoningEffort?: string | undefined;
  readonly workstation?: ProviderAdapterV2RuntimePolicy["workstation"];
}

/** Keep this outside collaboration mode; model-catalog mode text overrides client developer_instructions. */
export function buildCodexAdditionalContext(
  runtime: CodexRuntimeInfo,
  options: { readonly nativeSubagents?: boolean; readonly orchestration?: boolean } = {},
): Record<string, V2TurnStartParams__AdditionalContextEntry> {
  // Split values to fit per-entry caps; number keys because Codex emits them in key order.
  const sections =
    options.orchestration === false ? [] : t3CodeOrchestrationSections(options.nativeSubagents);
  return {
    ...Object.fromEntries(
      sections.map((section, index) => [
        `z3code_orchestration_${String(index + 1).padStart(2, "0")}`,
        { kind: "application" as const, value: section },
      ]),
    ),
    z3code_runtime: {
      kind: "application",
      value: buildRuntimeInstructions({
        harness: "Codex",
        ...runtime,
        runtimePolicy: { cwd: null, workstation: runtime.workstation },
      }),
    },
  };
}
