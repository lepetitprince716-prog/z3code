import type {
  BrowserAvailability,
  BrowserBackendError,
  BrowserOpenUrlResult,
  BrowserTaskSpace,
  ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";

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
  /**
   * The user holds the task space: the script handed it over, or the user took it. The agent's own
   * script reclaims it once the user agrees.
   */
  | {
      readonly _tag: "UserInControl";
      readonly spaceName: string;
      readonly output: string;
      readonly screenshots: ReadonlyArray<Uint8Array>;
    };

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
    /** Starts neither the browser nor a space, and never takes a space from the user. */
    readonly readTaskSpace: (
      threadId: ThreadId,
    ) => Effect.Effect<BrowserTaskSpace, BrowserBackendError>;
    /** Opens the URL as data in a new page of the thread's space, creating the space if needed. */
    readonly openUrl: (input: {
      readonly threadId: ThreadId;
      readonly url: string;
    }) => Effect.Effect<BrowserOpenUrlResult, BrowserBackendError>;
    /** Finishes a space the agent controls, keeping the user's pages, leaves one the user holds alone, and deletes the thread's screenshots. */
    readonly endTaskSpace: (
      threadId: ThreadId,
      reason?: "hibernate" | "archive",
    ) => Effect.Effect<void, BrowserBackendError>;
  }
>()("t3/browser/BrowserBackend") {}
