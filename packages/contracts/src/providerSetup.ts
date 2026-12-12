import * as Schema from "effect/Schema";

import { ProviderInstanceId } from "./providerInstance.ts";

/** Safe setup failure text. Never include OAuth codes, URLs, or native token data. */
export class ProviderSetupError extends Schema.TaggedError<ProviderSetupError>()(
  "ProviderSetupError",
  {
    instanceId: ProviderInstanceId,
    operation: Schema.String,
    detail: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.detail;
  }
}

const SIGN_IN_COMMAND_LEAD = "Run this command in a terminal on this workstation to sign in:\n";

export const signInCommandMessage = (command: string) => `${SIGN_IN_COMMAND_LEAD}${command}`;

export const signInCommandOf = (message: string | null | undefined) =>
  message?.startsWith(SIGN_IN_COMMAND_LEAD) ? message.slice(SIGN_IN_COMMAND_LEAD.length) : null;
