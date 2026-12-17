import * as Schema from "effect/Schema";
import { V2TurnStartParams } from "effect-codex-app-server/client";
import * as CodexSchema from "effect-codex-app-server/schema";

export { CodexAppServerClient, layerChildProcess } from "effect-codex-app-server/client";
export { MAX_THREAD_GOAL_OBJECTIVE_CHARS } from "effect-codex-app-server/schema";

export const decodeTurnApprovalPolicy = Schema.decodeUnknownEffect(
  Schema.Union([CodexSchema.V2TurnStartParams__AskForApproval, Schema.Null]),
);
export const decodeTurnSandboxPolicy = Schema.decodeUnknownEffect(
  Schema.Union([CodexSchema.V2TurnStartParams__SandboxPolicy, Schema.Null]),
);
export const decodeTurnReasoningEffort = Schema.decodeUnknownEffect(
  Schema.Union([CodexSchema.V2TurnStartParams__ReasoningEffort, Schema.Null]),
);
export const decodeTurnStartParams = Schema.decodeUnknownEffect(V2TurnStartParams);
export const isCyberAccessProgram = Schema.is(CodexSchema.V2TurnStartParams__CyberAccessProgram);
