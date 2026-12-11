import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";

/** The terminal's own keys for select all and copy: Cmd+A and Cmd+C on macOS. */
export const terminalKeys = Effect.gen(function* () {
  return (yield* HostProcess.Platform) === "darwin"
    ? { selectAll: "Meta+a", copy: "Meta+c" }
    : { selectAll: "Control+Shift+A", copy: "Control+Shift+C" };
});
