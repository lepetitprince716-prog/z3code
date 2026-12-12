import { ENVIRONMENT_NAME_MAX_LENGTH, type EnvironmentId } from "@t3tools/contracts";
import { resolveRemotePairingTarget } from "@t3tools/shared/remote";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m } from "~/i18n/messages";

import { PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { T, useGT } from "gt-react";

import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";

import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { stackedThreadToast, toastManager } from "../ui/toast";

import { Button } from "../ui/button";

import { connectPairing as connectPairingAtom } from "~/connection/onboarding";

import type { EnvironmentPresentation } from "~/state/environments";
export interface AddEnvironmentPrefill {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly host: string | null;
}
import { useAtomCommand } from "../../state/use-atom-command";

import { parsePairingUrlFields, parseRemotePairingFields } from "./ConnectionsSettings.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function AddEnvironmentDialog({
  open,
  prefill = null,
  routeTarget,
  error,
  onOpenChange,
  onErrorChange,
  onLink,
}: {
  readonly open: boolean;
  /** A machine the user chose elsewhere to pair with; they supply only the pairing code. */
  readonly prefill?: AddEnvironmentPrefill | null;
  readonly routeTarget: EnvironmentPresentation | null;
  readonly error: string | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onErrorChange: (error: string | null) => void;
  readonly onLink?: (environmentId: EnvironmentId, address: string) => Promise<boolean>;
}) {
  const gt = useGT();
  const canPair =
    window.isSecureContext && !!window.crypto.subtle && typeof indexedDB !== "undefined";
  const connectPairing = useAtomCommand(connectPairingAtom, { reportFailure: false });
  const [savedBackendHost, setSavedBackendHost] = useState(prefill?.host ?? "");
  const [localName, setLocalName] = useState("");
  const [sendTasks, setSendTasks] = useState(true);
  const [savedBackendPairingCode, setSavedBackendPairingCode] = useState("");
  const [isAddingSavedBackend, setIsAddingSavedBackend] = useState(false);
  const savedBackendSessionRef = useRef(0);
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      savedBackendSessionRef.current += 1;
      setSavedBackendHost(prefill?.host ?? "");
      setLocalName("");
      setSendTasks(true);
      setSavedBackendPairingCode("");
    }
    onOpenChange(nextOpen);
  };
  const handleAddSavedBackend = async () => {
    setIsAddingSavedBackend(true);
    onErrorChange(null);
    const session = savedBackendSessionRef.current;
    let remotePairingInput: ReturnType<typeof parseRemotePairingFields>;
    try {
      remotePairingInput = parseRemotePairingFields({
        host: savedBackendHost,
        pairingCode: savedBackendPairingCode,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? (thrownErrorMessage(error, m) ?? error.message)
          : gt`Failed to add backend.`;
      onErrorChange(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not add backend`,
          description: message,
        }),
      );
      setIsAddingSavedBackend(false);
      return;
    }

    const expected = routeTarget ?? prefill;
    const result = await connectPairing({
      ...remotePairingInput,
      ...(!routeTarget && localName.trim() ? { localName: localName.trim() } : {}),
      ...(expected ? { expectedEnvironmentId: expected.environmentId } : {}),
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        const message =
          error instanceof Error
            ? (thrownErrorMessage(error, m) ?? error.message)
            : gt`Failed to add backend.`;
        onErrorChange(message);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Could not add backend`,
            description: message,
          }),
        );
      }
      setIsAddingSavedBackend(false);
      return;
    }

    if (session !== savedBackendSessionRef.current) {
      setIsAddingSavedBackend(false);
      return;
    }
    const linked =
      !routeTarget && sendTasks && onLink
        ? await onLink(result.value, resolveRemotePairingTarget(remotePairingInput).httpBaseUrl)
        : null;
    handleOpenChange(false);
    toastManager.add(
      routeTarget
        ? {
            type: "success",
            title: gt`Route added`,
            description: gt`${{ environment: routeTarget.label }} now has another way to connect.`,
          }
        : linked === false
          ? {
              type: "warning",
              title: gt`Workstation paired without a task link`,
              description: gt`Check link permissions on both workstations, then create the link here.`,
            }
          : {
              type: "success",
              title: gt`Workstation added`,
              description: linked
                ? gt`Agents here can now send tasks to this workstation.`
                : gt`z3connect will reconnect automatically.`,
            },
    );
    setIsAddingSavedBackend(false);
  };

  const handleSavedBackendHostChange = (value: string) => {
    const parsedPairingUrl = parsePairingUrlFields(value);
    if (parsedPairingUrl) {
      setSavedBackendHost(parsedPairingUrl.host);
      setSavedBackendPairingCode(parsedPairingUrl.pairingCode);
      return;
    }
    setSavedBackendHost(value);
  };
  const renderRemoteFields = () => (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-foreground">
            <T>Pairing link or host</T>
          </span>
          <Input
            value={savedBackendHost}
            onChange={(event) => handleSavedBackendHostChange(event.target.value)}
            placeholder="https://workstation.example.com"
            disabled={isAddingSavedBackend}
            spellCheck={false}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-foreground">
            <T>Pairing code</T>
          </span>
          <Input
            value={savedBackendPairingCode}
            onChange={(event) => setSavedBackendPairingCode(event.target.value)}
            placeholder={gt`PAIRCODE`}
            disabled={isAddingSavedBackend}
            spellCheck={false}
          />
        </label>
      </div>
      {!routeTarget ? (
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-foreground">
            <T>Name on this device</T>
          </span>
          <Input
            value={localName}
            onChange={(event) => setLocalName(event.target.value)}
            placeholder={prefill?.label ?? gt`Use the workstation’s name`}
            maxLength={ENVIRONMENT_NAME_MAX_LENGTH}
            disabled={isAddingSavedBackend}
          />
        </label>
      ) : null}
    </div>
  );
  const renderRemoteModeBody = () => (
    <div className="space-y-4">
      {renderRemoteFields()}
      {!routeTarget && onLink ? (
        <label className="flex cursor-pointer items-start gap-2.5 text-sm">
          <Checkbox
            checked={sendTasks}
            onCheckedChange={setSendTasks}
            disabled={isAddingSavedBackend}
          />
          <span>
            <span className="block font-medium">
              <T>Send tasks from here</T>
            </span>
            <span className="block text-xs text-muted-foreground">
              <T>
                Enable links on both workstations and create a one-way link. Tasks require approval.
              </T>
            </span>
          </span>
        </label>
      ) : null}
      {!canPair ? (
        <p className="text-sm text-muted-foreground">
          <T>
            Pairing needs a browser that can save a private key. Open this page over HTTPS or on
            localhost.
          </T>
        </p>
      ) : savedBackendHost.trim().toLowerCase().startsWith("http://") ? (
        <p className="text-sm text-muted-foreground">
          <T>
            This HTTP connection is not encrypted. Anyone on the network could read or change the
            conversation.
          </T>
        </p>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <Button
        variant="outline"
        className="w-full"
        disabled={!canPair || isAddingSavedBackend}
        onClick={() => void handleAddSavedBackend()}
      >
        <PlusIcon className="size-3.5" />
        {isAddingSavedBackend ? gt`Adding…` : routeTarget ? gt`Add route` : gt`Add workstation`}
      </Button>
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <SharedTooltipTrigger
        render={
          <DialogTrigger
            render={
              <Button size="xs" variant="ghost-muted" aria-label={gt`Add workstation`}>
                <PlusIcon className="size-3" />
                <span>
                  <T>Add workstation</T>
                </span>
              </Button>
            }
          />
        }
        label={
          <>
            <T>Add workstation</T>
          </>
        }
      />
      <DialogPopup className="max-h-[80dvh] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {routeTarget
              ? gt`Add a route to ${{ environment: routeTarget.label }}`
              : prefill
                ? gt`Connect to ${{ environment: prefill.label }}`
                : gt`Add workstation`}
          </DialogTitle>
          <DialogDescription>
            {routeTarget
              ? gt`Pair this machine again over another address, such as its LAN address. It joins the existing routes instead of adding a second machine.`
              : prefill
                ? gt`Create a pairing code on ${{ environment: prefill.label }}, in its Settings → Sharing & access or with \`t3 auth pairing create\`, and enter it here.`
                : gt`Paste a pairing link from the other workstation, or enter its address and pairing code. z3connect connects directly without a relay.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>{renderRemoteModeBody()}</DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
