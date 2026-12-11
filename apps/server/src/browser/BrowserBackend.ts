import type { BrowserAvailability, ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export class BrowserBackendError extends Schema.TaggedError<BrowserBackendError>()(
  "BrowserBackendError",
  {
    operation: Schema.Literals(["script", "guide", "cleanup"]),
    threadId: Schema.optional(Schema.String),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    switch (this.operation) {
      case "script":
        return "Couldn't run the browser script.";
      case "guide":
        return "Couldn't read the browser's usage guide.";
      case "cleanup":
        return "Couldn't end the thread's browser task space.";
    }
  }
}

export type BrowserScriptResult =
  | {
      readonly _tag: "Completed";
      readonly output: string;
      /** PNG files the script saved into its screenshot folder, in name order. */
      readonly screenshots: ReadonlyArray<Uint8Array>;
    }
  | { readonly _tag: "Failed"; readonly output: string }
  | { readonly _tag: "Unreachable"; readonly output: string }
  | { readonly _tag: "TimedOut"; readonly timeoutMs: number }
  /** The user holds the task space; the agent's own script reclaims it once the user agrees. */
  | { readonly _tag: "UserInControl"; readonly spaceName: string; readonly output: string };

export class BrowserBackend extends Context.Service<
  BrowserBackend,
  {
    /** As read when the server started or last refreshed; nothing checks on a timer. */
    readonly availability: Effect.Effect<BrowserAvailability>;
    readonly refreshAvailability: Effect.Effect<BrowserAvailability>;
    readonly runScript: (input: {
      readonly threadId: ThreadId;
      readonly script: string;
      readonly timeoutMs: number;
    }) => Effect.Effect<BrowserScriptResult, BrowserBackendError>;
    /** Without a topic, the guide's contents and opening section. */
    readonly guide: (topic: string | undefined) => Effect.Effect<string, BrowserBackendError>;
    /** Finishes a space the agent controls, keeping the user's pages, leaves one the user holds alone, and deletes the thread's screenshots. */
    readonly endTaskSpace: (threadId: ThreadId) => Effect.Effect<void, BrowserBackendError>;
  }
>()("t3/browser/BrowserBackend") {}
