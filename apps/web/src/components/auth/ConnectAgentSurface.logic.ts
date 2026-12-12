import {
  type AuthMcpApprovalDecision,
  type AuthMcpApprovalDetails,
  type AuthMcpClientAccess,
} from "@t3tools/contracts";
import { isLoopbackHost } from "@t3tools/shared/loopbackHost";

export function resolveMcpAccess(
  requested: AuthMcpClientAccess | null,
  hasCode: boolean,
): AuthMcpClientAccess {
  return requested ?? (hasCode ? "auto" : "read-only");
}

/**
 * What Approve sends. A typed code is always checked as a code, even when the browser's
 * session could approve. Null: nothing to send.
 */
export function resolveApprovalDecision(input: {
  readonly code: string;
  readonly access: AuthMcpClientAccess;
  readonly details: AuthMcpApprovalDetails;
}): Exclude<AuthMcpApprovalDecision, { readonly _tag: "deny" }> | null {
  const code = input.code.trim();
  if (code.length > 0) {
    return {
      _tag: "pairing-code",
      access: input.access,
      code,
    };
  }
  const { csrfToken, oneClickAccess } = input.details;
  return csrfToken !== undefined && (oneClickAccess ?? []).includes(input.access)
    ? { _tag: "browser-session", access: input.access, csrfToken }
    : null;
}

/**
 * The address to send the window to after a decision, or null. Only https, or http on this
 * computer, can carry a sign-in to an agent; anything else, such as `javascript:`, is refused.
 */
export function agentRedirectUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  return parsed.protocol === "https:" ||
    (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))
    ? parsed.toString()
    : null;
}
