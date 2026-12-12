import {
  Job,
  JobId,
  OrchestratorMcpFailure,
  ProcessIdentity,
  ThreadProcessUsage,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as Jobs from "../../../jobs/Jobs.ts";
import { ProviderSessionManagerV2 } from "../../../orchestration-v2/ProviderSessionManager.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  success: Job,
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
    Jobs.Jobs,
  ],
};

const JobStartTool = Tool.make("job_start", {
  ...shared,
  description: "Run sh outside this session. Logs to logFile; exit wakes you.",
  parameters: Schema.Struct({
    command: Schema.String.check(Schema.isMinLength(1)),
    cwd: Schema.optionalKey(Schema.String).annotate({
      description: "Inside this thread's workspace; default its root.",
    }),
  }),
})
  .annotate(Tool.Title, "Start job")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const JobStopTool = Tool.make("job_stop", {
  ...shared,
  description: "Stop this thread's job. Force after 10 s.",
  parameters: Schema.Struct({ jobId: JobId }),
})
  .annotate(Tool.Title, "Stop job")
  .annotate(Tool.Destructive, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const ProcessesTool = Tool.make("processes", {
  ...shared,
  description: "List this thread's processes and jobs. To stop a child use its pid and startTime.",
  dependencies: [...shared.dependencies, ProviderSessionManagerV2],
  parameters: Schema.Struct({ stop: Schema.optionalKey(ProcessIdentity) }),
  success: Schema.Struct({ session: ThreadProcessUsage, jobs: Schema.Array(Job) }),
})
  .annotate(Tool.Title, "Inspect thread processes")
  .annotate(Tool.Destructive, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const JobToolkit = Toolkit.make(JobStartTool, JobStopTool, ProcessesTool);
