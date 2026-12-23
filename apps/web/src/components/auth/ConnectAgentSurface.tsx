import {
  type AuthMcpApprovalDecision,
  type AuthMcpApprovalDetails,
  AuthMcpApprovalError,
  AuthMcpClientAccess,
  AuthMcpAuthorizationRequest,
} from "@t3tools/contracts";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { isLoopbackHost } from "@t3tools/shared/loopbackHost";
import { readPairingCode } from "@t3tools/shared/remote";
import { EyeIcon, type LucideIcon } from "lucide-react";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { msg, T, useGT, useMessages, Var, type Msg } from "gt-react";
import { useEffect, useId, useState } from "react";

import { m } from "../../i18n/messages";

import { PrimaryEnvironmentHttpClient } from "~/environments/primary/httpClient";
import { runPrimaryHttp } from "~/lib/runtime";
import {
  agentRedirectUrl,
  resolveApprovalDecision,
  resolveMcpAccess,
} from "./ConnectAgentSurface.logic";
import { runtimeModeConfig } from "../chat/runtimeModeConfig";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Radio, RadioGroup } from "../ui/radio-group";
import { Spinner } from "../ui/spinner";
import { StandalonePage, StandalonePageActions, StandalonePageHeader } from "../ui/standalone-page";

export const accessConfig: Record<
  AuthMcpClientAccess,
  { readonly label: string | Msg; readonly description: string; readonly icon: LucideIcon }
> = {
  "read-only": {
    label: msg("Read only"),
    description: msg("Read projects and threads. Cannot start, message or change anything."),
    icon: EyeIcon,
  },
  ...runtimeModeConfig,
};

const ARM_DELAY_MS = 700;
const UNSAFE_REDIRECT = msg("The workstation returned an address this page will not open.");

function followRedirect(url: string): boolean {
  const safe = agentRedirectUrl(url);
  if (safe !== null) window.location.replace(safe);
  return safe !== null;
}

function redirectsToThisComputer(redirectHost: string): boolean {
  return isLoopbackHost(new URL(`http://${redirectHost}`).hostname);
}

type Loaded =
  | { readonly status: "loading" }
  | { readonly status: "invalid"; readonly message: string }
  | { readonly status: "ready"; readonly details: AuthMcpApprovalDetails };

const UNREACHABLE = msg("Couldn't reach this workstation. Try again.");
const isApprovalError = Schema.is(AuthMcpApprovalError);

type McpApprovalAnswer<A> =
  | { readonly kind: "ok"; readonly value: A }
  | { readonly kind: "redirect"; readonly url: string }
  | { readonly kind: "error"; readonly message: string };

function runApproval<A>(
  call: (
    client: Context.Service.Shape<typeof PrimaryEnvironmentHttpClient>,
  ) => Effect.Effect<A | { readonly redirectTo: string }, unknown>,
): Promise<McpApprovalAnswer<A>> {
  return runPrimaryHttp(
    PrimaryEnvironmentHttpClient.pipe(
      Effect.flatMap(call),
      Effect.map((value): McpApprovalAnswer<A> =>
        typeof value === "object" && value !== null && "redirectTo" in value
          ? { kind: "redirect", url: value.redirectTo }
          : { kind: "ok", value: value as A },
      ),
      Effect.catch((error) =>
        Effect.succeed<McpApprovalAnswer<A>>({
          kind: "error",
          message:
            (isApprovalError(error) ? errorDisplayMessage(error, m) : null) ?? m(UNREACHABLE),
        }),
      ),
    ),
  ).catch((): McpApprovalAnswer<A> => ({ kind: "error", message: m(UNREACHABLE) }));
}

const loadApproval = (authorization: AuthMcpAuthorizationRequest) =>
  runApproval<AuthMcpApprovalDetails>((client) =>
    client.mcpOAuth.approval({ headers: {}, payload: authorization }),
  );
const sendDecision = (
  authorization: AuthMcpAuthorizationRequest,
  decision: AuthMcpApprovalDecision,
) =>
  runApproval<unknown>((client) =>
    client.mcpOAuth.decision({ headers: {}, payload: { authorization, decision } }),
  );

const decodeAuthorizationRequest = Schema.decodeSync(AuthMcpAuthorizationRequest);

/** The agent's OAuth request from this page's query; other parameters are ignored. */
function readAuthorizationRequest(): AuthMcpAuthorizationRequest {
  return decodeAuthorizationRequest(Object.fromEntries(new URL(window.location.href).searchParams));
}

/** The consent screen for one agent sign-in, approved with a code or this browser's session. */
export function ConnectAgentSurface() {
  const [authorization] = useState(readAuthorizationRequest);
  const gt = useGT();
  const messages = useMessages();
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [requestedAccess, setAccess] = useState<AuthMcpClientAccess | null>(null);
  const [pairingCode, setPairingCode] = useState("");
  const [armed, setArmed] = useState(false);
  const access = resolveMcpAccess(requestedAccess, pairingCode.trim().length > 0);
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, setPending] = useState<"approve" | "deny" | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the MCP OAuth approval and redirects the window or stores details, ignoring stale answers
  useEffect(() => {
    let cancelled = false;
    void loadApproval(authorization).then((answer) => {
      if (cancelled) return;
      if (answer.kind === "redirect") {
        if (!followRedirect(answer.url)) {
          setLoaded({ status: "invalid", message: m(UNSAFE_REDIRECT) });
        }
        return;
      }
      setLoaded(
        answer.kind === "error"
          ? { status: "invalid", message: answer.message }
          : { status: "ready", details: answer.value },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [authorization]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps Approve off briefly after the page shows or regains focus, so a click aimed at another window cannot land on it
  useEffect(() => {
    if (loaded.status !== "ready") return;
    let timer = window.setTimeout(() => setArmed(true), ARM_DELAY_MS);
    const rearm = () => {
      setArmed(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setArmed(true), ARM_DELAY_MS);
    };
    window.addEventListener("focus", rearm);
    document.addEventListener("visibilitychange", rearm);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", rearm);
      document.removeEventListener("visibilitychange", rearm);
    };
  }, [loaded.status]);

  const decide = async (choice: "approve" | "deny", details: AuthMcpApprovalDetails) => {
    const decision: AuthMcpApprovalDecision | null =
      choice === "deny"
        ? { _tag: "deny" }
        : resolveApprovalDecision({ code: pairingCode, access, details });
    if (decision === null) return;
    setPending(choice);
    setErrorMessage("");
    const answer = await sendDecision(authorization, decision);
    if (answer.kind === "redirect" && followRedirect(answer.url)) return;
    setPending(null);
    setErrorMessage(
      answer.kind === "error"
        ? answer.message
        : answer.kind === "redirect"
          ? messages(UNSAFE_REDIRECT)
          : gt`The sign-in could not continue.`,
    );
  };

  if (loaded.status === "loading") {
    return (
      <StandalonePage>
        <StandalonePageHeader
          title={gt`Checking the sign-in request`}
          description={gt`This takes a moment.`}
        />
        <StandalonePageActions>
          <Button disabled>
            <Spinner size="sm" />
            <T>Checking…</T>
          </Button>
        </StandalonePageActions>
      </StandalonePage>
    );
  }

  if (loaded.status === "invalid") {
    return (
      <StandalonePage>
        <StandalonePageHeader
          title={gt`This sign-in cannot continue`}
          description={gt`Close this page and start the sign-in again from your agent.`}
        />
        <p className="mt-3 text-xs [overflow-wrap:anywhere] text-secondary-label">
          {loaded.message}
        </p>
      </StandalonePage>
    );
  }

  const { details } = loaded;
  const canApprove =
    armed &&
    pending === null &&
    resolveApprovalDecision({ code: pairingCode, access, details }) !== null;
  return (
    <StandalonePage>
      <StandalonePageHeader
        title={gt`Connect ${{ app: details.clientName }}`}
        description={
          <T>
            An app that calls itself <Var>{details.clientName}</Var> wants to use the conversations
            in every project on{" "}
            <span className="text-foreground">
              <Var>{details.environmentHost}</Var>
            </span>
            . Approve only a sign-in you just started.
          </T>
        }
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (canApprove) void decide("approve", details);
        }}
      >
        <div className="mt-6 grid gap-1">
          <p className="text-sm font-medium">
            <T>Access goes to</T>
          </p>
          <p className="text-sm [overflow-wrap:anywhere] text-muted-foreground">
            {redirectsToThisComputer(details.redirectHost)
              ? gt`${{ host: details.redirectHost }}, on the computer that opened this page`
              : gt`${{ host: details.redirectHost }}. Whoever runs it gets this access.`}
          </p>
        </div>

        <div className="mt-6 grid gap-2">
          <label className="text-sm font-medium" htmlFor="connect-agent-pairing-code">
            <T>Pairing code</T>
          </label>
          <Input
            id="connect-agent-pairing-code"
            autoCapitalize="none"
            autoComplete="one-time-code"
            autoCorrect="off"
            disabled={pending !== null}
            nativeInput
            onChange={(event) => setPairingCode(readPairingCode(event.currentTarget.value))}
            aria-describedby="connect-agent-pairing-hint"
            spellCheck={false}
            value={pairingCode}
          />
          <p id="connect-agent-pairing-hint" className="text-xs text-muted-foreground">
            <T>
              Get one from Settings → Sharing & access, or run{" "}
              <code className="font-mono">z3code pair</code> on the workstation.
            </T>
          </p>
        </div>

        <div className="mt-6 grid gap-3">
          <p id="connect-agent-access-label" className="text-sm font-medium">
            <T>What it may do</T>
          </p>
          <RadioGroup
            aria-labelledby="connect-agent-access-label"
            value={access}
            onValueChange={(value) => setAccess(value as AuthMcpClientAccess)}
          >
            {AuthMcpClientAccess.literals.map((option) => (
              <AccessOption key={option} access={option} />
            ))}
          </RadioGroup>
        </div>

        {errorMessage ? (
          <p role="alert" className="mt-6 text-sm text-error-foreground">
            {errorMessage}
          </p>
        ) : null}

        <StandalonePageActions>
          <Button disabled={!canApprove} type="submit">
            {pending === "approve"
              ? gt`Approving…`
              : gt`Approve ${{ level: messages(accessConfig[access].label) }}`}
          </Button>
          <Button
            disabled={pending !== null}
            onClick={() => void decide("deny", details)}
            type="button"
            variant="ghost"
          >
            {pending === "deny" ? gt`Denying…` : gt`Deny`}
          </Button>
        </StandalonePageActions>
      </form>
    </StandalonePage>
  );
}

function AccessOption({ access }: { readonly access: AuthMcpClientAccess }) {
  const messages = useMessages();
  const id = useId();
  const { label, description } = accessConfig[access];
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-5 items-center">
        <Radio id={id} value={access} aria-describedby={`${id}-detail`} />
      </span>
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-sm text-foreground">{messages(label)}</span>
        <span id={`${id}-detail`} className="block text-xs text-muted-foreground">
          {messages(description)}
        </span>
      </label>
    </div>
  );
}
