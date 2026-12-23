import { connectionStatusTitle } from "@t3tools/client-runtime/connection";
import { useGT, useMessages } from "gt-react";
import { type ComponentProps, useState } from "react";

import { environmentCatalog } from "../connection/catalog";
import type { EnvironmentPresentation } from "../state/environments";
import { useAtomCommand } from "../state/use-atom-command";
import { useConnectionDiagnosis } from "./settings/ConnectionDiagnosisDetails";
import { Button } from "./ui/button";

/** Why a workstation is away, in one line. */
export function WorkstationAwayReason({
  environment,
}: {
  readonly environment: EnvironmentPresentation;
}) {
  const gt = useGT();
  const m = useMessages();
  const { diagnosis } = useConnectionDiagnosis(environment);
  if (!environment.entry.enabled) return gt`It is switched off here.`;
  return diagnosis?.headline ?? connectionStatusTitle(environment.connection, m);
}

/**
 * Whether the page still waits for the attempt that ran when it opened, which usually succeeds
 * within a moment. Once a page has offered Reconnect, the button stays while it tries.
 */
export function useOpeningAttempt(connecting: boolean) {
  const [isOpening, setIsOpening] = useState(connecting);
  if (isOpening && !connecting) setIsOpening(false);
  return isOpening && connecting;
}

/** Tries the connection again at once, or switches a workstation that is off back on. */
export function ReconnectButton({
  environment,
  ...props
}: { readonly environment: EnvironmentPresentation } & Pick<
  ComponentProps<typeof Button>,
  "size" | "variant"
>) {
  const gt = useGT();
  const retryNow = useAtomCommand(environmentCatalog.retryNow);
  const setEnabled = useAtomCommand(environmentCatalog.setEnabled);
  const { connection, entry, environmentId } = environment;
  // Trying again cannot help a workstation that is too old or too new for this page.
  if (connection.phase === "unsupported") return null;
  const reconnect = () =>
    void (entry.enabled ? retryNow(environmentId) : setEnabled({ environmentId, enabled: true }));
  // Aria-disabled while it tries, so a press from the keyboard keeps its place on the page.
  const trying = connection.phase === "connecting";
  return (
    <Button {...props} aria-disabled={trying} onClick={trying ? undefined : reconnect}>
      {gt`Reconnect`}
    </Button>
  );
}
