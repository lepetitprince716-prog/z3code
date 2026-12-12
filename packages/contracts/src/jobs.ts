import * as Schema from "effect/Schema";

import { IsoDateTime, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const JobId = TrimmedNonEmptyString.pipe(Schema.brand("JobId"));
export type JobId = typeof JobId.Type;

/**
 * `lost`: the process was gone without recording an exit code, as after a reboot or a kill that
 * also took its wrapper. A lost job is never stopped.
 */
export const JobState = Schema.Literals(["running", "exited", "lost"]);
export type JobState = typeof JobState.Type;

export const Job = Schema.Struct({
  id: JobId,
  threadId: ThreadId,
  command: Schema.String,
  cwd: Schema.String,
  logFile: Schema.String,
  pid: Schema.Int,
  startedAt: IsoDateTime,
  state: JobState,
  /** Null while running, when lost, and when a stop had to kill the job outright. */
  exitCode: Schema.NullOr(Schema.Int),
  endedAt: Schema.NullOr(IsoDateTime),
  stoppedBy: Schema.NullOr(Schema.Literals(["thread", "user"])),
});
export type Job = typeof Job.Type;

export const JobListInput = Schema.Struct({ threadId: ThreadId });
export type JobListInput = typeof JobListInput.Type;

export const JobRef = Schema.Struct({ threadId: ThreadId, jobId: JobId });
export type JobRef = typeof JobRef.Type;

export const JobLog = Schema.Struct({ text: Schema.String, truncated: Schema.Boolean });
export type JobLog = typeof JobLog.Type;

export class JobError extends Schema.TaggedError<JobError>()("JobError", {
  message: Schema.String,
}) {}
