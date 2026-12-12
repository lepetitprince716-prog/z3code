import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as BrowserBackend from "../../../browser/BrowserBackend.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const dependencies = [
  McpInvocationContext.McpInvocationContext,
  ThreadManagementService.ThreadManagementService,
  BrowserBackend.BrowserBackend,
];

const BrowserTool = Tool.make("browser", {
  description:
    "Run JavaScript against this thread's ego lite browser task space, `task`. Returns its console.log text and the PNG screenshots it saves in the folder `SHOTS`. Read browser_guide first.",
  parameters: Schema.Struct({
    script: Schema.String.check(Schema.isMinLength(1)).annotate({
      description: "Top-level await works.",
    }),
    timeoutMs: Schema.optionalKey(
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 600_000 })),
    ).annotate({ description: "Default 120000." }),
  }),
  success: Schema.Struct({
    output: Schema.String,
    screenshots: Schema.Array(Schema.Uint8Array),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Browser")
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWithoutBrowser);

const BrowserGuideTool = Tool.make("browser_guide", {
  description:
    "Read ego lite's usage guide for the browser tool: its contents and first section, or the sections whose title contains `topic`.",
  parameters: Schema.Struct({ topic: Schema.optionalKey(Schema.String) }),
  success: Schema.String,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Browser guide")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWithoutBrowser);

export const BrowserToolkit = Toolkit.make(BrowserTool, BrowserGuideTool);

/** Screenshots go back as image blocks, and no structured copy repeats their bytes. */
export const browserContent = {
  browser: ({ output, screenshots }: typeof BrowserTool.successSchema.Type) => [
    { type: "text" as const, text: output },
    ...screenshots.map((data) => ({ type: "image" as const, data, mimeType: "image/png" })),
  ],
};
