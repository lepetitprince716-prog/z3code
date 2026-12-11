import type { EnvironmentId, ThreadId } from "@t3tools/contracts";

export interface LinkedThreadTarget {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

export function resolveLinkedThreadOpen(input: {
  readonly environmentId: EnvironmentId;
  readonly viaEnvironmentId: EnvironmentId;
  readonly saved: boolean;
}): "direct" | "unavailable" {
  return input.environmentId === input.viaEnvironmentId || input.saved ? "direct" : "unavailable";
}
