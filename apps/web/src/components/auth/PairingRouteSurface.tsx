import { readPairingCode } from "@t3tools/shared/remote";
import { msg, T, useGT } from "gt-react";
import React, { startTransition, useEffect, useEffectEvent, useRef, useState } from "react";

import {
  isSignedInDespite,
  peekPairingTokenFromUrl,
  stripPairingTokenFromUrl,
  submitServerAuthCredential,
} from "../../environments/primary";
import { m } from "../../i18n/messages";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { StandalonePage, StandalonePageActions, StandalonePageHeader } from "../ui/standalone-page";

export function PairingPendingSurface() {
  const gt = useGT();
  return (
    <StandalonePage>
      <StandalonePageHeader
        title={gt`Pairing with this workstation`}
        description={gt`Checking the pairing code. This takes a moment.`}
      />
      <StandalonePageActions>
        <Button disabled>
          <Spinner size="sm" />
          <T>Pairing…</T>
        </Button>
      </StandalonePageActions>
    </StandalonePage>
  );
}

export function PairingRouteSurface({
  initialErrorMessage,
  onAuthenticated,
}: {
  initialErrorMessage?: string;
  onAuthenticated: () => void;
}) {
  const gt = useGT();
  const [autoPairToken] = useState(peekPairingTokenFromUrl);
  const [credential, setCredential] = useState(autoPairToken ?? "");
  const [errorMessage, setErrorMessage] = useState(initialErrorMessage ?? "");
  const [isSubmitting, setIsSubmitting] = useState(Boolean(autoPairToken));
  // A pairing link submits its own code, so the form shows only when that fails.
  const [linkPending, setLinkPending] = useState(Boolean(autoPairToken));
  const inputRef = useRef<HTMLInputElement>(null);
  const autoSubmitAttemptedRef = useRef(false);

  const submitCredential = async (nextCredential: string) => {
    setIsSubmitting(true);
    setErrorMessage("");

    const submitError = await submitServerAuthCredential(nextCredential)
      .catch(async (error: unknown) => {
        // A link works once and gets opened again, so where it did its work it opens the app.
        if (!linkPending || !(await isSignedInDespite(error))) throw error;
      })
      .then(() => null, errorMessageFromUnknown);

    if (submitError) {
      setIsSubmitting(false);
      setLinkPending(false);
      setErrorMessage(submitError);
      inputRef.current?.focus();
      inputRef.current?.select();
      return;
    }

    startTransition(() => {
      onAuthenticated();
    });
  };

  const autoSubmit = useEffectEvent((token: string) => {
    void submitCredential(token);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- strips the pairing token from the URL and submits it once when the route carries one
  useEffect(() => {
    if (!autoPairToken || autoSubmitAttemptedRef.current) {
      return;
    }

    autoSubmitAttemptedRef.current = true;
    stripPairingTokenFromUrl();
    autoSubmit(autoPairToken);
  }, [autoPairToken]);

  if (linkPending) return <PairingPendingSurface />;

  return (
    <StandalonePage>
      <StandalonePageHeader
        title={gt`Pair with this workstation`}
        description={
          <T>
            Run <code className="font-mono text-foreground">z3code pair</code> on the workstation,
            then open its link or paste the code here.
          </T>
        }
      />
      <form
        onSubmit={(event: React.SubmitEvent<HTMLFormElement>) => {
          event.preventDefault();
          if (!isSubmitting) void submitCredential(credential);
        }}
      >
        <div className="mt-6 grid gap-2">
          <label className="text-sm font-medium" htmlFor="pairing-token">
            <T>Pairing code</T>
          </label>
          <Input
            ref={inputRef}
            id="pairing-token"
            autoFocus
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            nativeInput
            readOnly={isSubmitting}
            onChange={(event) => setCredential(readPairingCode(event.currentTarget.value))}
            aria-describedby={errorMessage ? "pairing-error" : undefined}
            aria-invalid={errorMessage ? true : undefined}
            spellCheck={false}
            value={credential}
          />
          {errorMessage ? (
            <p id="pairing-error" role="alert" className="text-sm text-error-foreground">
              {errorMessage}
            </p>
          ) : null}
        </div>
        <StandalonePageActions>
          <Button type="submit" disabled={credential.trim() === ""} aria-disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Spinner size="sm" />
                <T>Pairing…</T>
              </>
            ) : (
              <T>Pair</T>
            )}
          </Button>
        </StandalonePageActions>
      </form>
    </StandalonePage>
  );
}

function errorMessageFromUnknown(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }

  return m(msg("Pairing did not work. Try again."));
}
