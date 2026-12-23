import { ENVIRONMENT_NAME_MAX_LENGTH, type EnvironmentId } from "@t3tools/contracts";
import { parsePairingLink, resolveRemotePairingTarget } from "@t3tools/shared/remote";
import { ConnectionTransientError } from "@t3tools/client-runtime/connection";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import * as Schema from "effect/Schema";
import { m } from "~/i18n/messages";

import { PlusIcon } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { T, useGT } from "gt-react";

import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";

import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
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
import { SETTINGS_ADD_PROPS } from "./settingsItemFocus";
export interface AddEnvironmentPrefill {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly host: string | null;
}
import { useAtomCommand } from "../../state/use-atom-command";

import { parseRemotePairingFields } from "./ConnectionsSettings.logic";
import { SettingsFoldedText } from "./SettingsFold";
import { useWorkstationDirectory } from "./useWorkstationDirectory";

const isConnectionTransientError = Schema.is(ConnectionTransientError);
const pendingPairingKey = "z3connect:pair";
interface PairingDraft {
  host: string;
  pairingCode: string;
  localName: string;
  sendTasks: boolean;
  route: Pick<EnvironmentPresentation, "environmentId" | "label"> | null;
  prefill: AddEnvironmentPrefill | null;
}

export interface AddEnvironmentError {
  readonly message: string;
  /** The original failure, when `message` only says what it means. */
  readonly detail?: string;
}

export function AddEnvironmentDialog({
  open,
  prefill: initialPrefill = null,
  routeTarget: initialRoute,
  error,
  onOpenChange,
  onErrorChange,
  onLink,
}: {
  readonly open: boolean;
  /** A machine the user chose elsewhere to pair with; they supply only the pairing code. */
  readonly prefill?: AddEnvironmentPrefill | null;
  readonly routeTarget: EnvironmentPresentation | null;
  readonly error: AddEnvironmentError | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onErrorChange: (error: AddEnvironmentError | null) => void;
  readonly onLink?: (environmentId: EnvironmentId, address: string) => Promise<boolean>;
}) {
  const gt = useGT();
  const directory = useWorkstationDirectory();
  const [restored, setRestored] = useState<PairingDraft | null>(() => {
    const value = sessionStorage.getItem(pendingPairingKey);
    return value ? JSON.parse(value) : null;
  });
  const routeTarget = initialRoute ?? restored?.route;
  const prefill = initialPrefill ?? restored?.prefill;
  const canPair =
    window.isSecureContext && !!window.crypto.subtle && typeof indexedDB !== "undefined";
  const connectPairing = useAtomCommand(connectPairingAtom, { reportFailure: false });
  const [savedBackendHost, setSavedBackendHost] = useState(restored?.host ?? prefill?.host ?? "");
  const [localName, setLocalName] = useState(restored?.localName ?? "");
  const [sendTasks, setSendTasks] = useState(restored?.sendTasks ?? true);
  const [savedBackendPairingCode, setSavedBackendPairingCode] = useState(
    restored?.pairingCode ?? "",
  );
  const [isAddingSavedBackend, setIsAddingSavedBackend] = useState(restored !== null);
  const formId = useId();
  const hostInput = useRef<HTMLInputElement>(null);
  const pairingCodeInput = useRef<HTMLInputElement>(null);
  const fail = (failure: AddEnvironmentError, field: typeof hostInput) => {
    // The fields only take focus once they are enabled again.
    flushSync(() => {
      onErrorChange(failure);
      setIsAddingSavedBackend(false);
    });
    field.current?.focus();
  };
  const savedBackendSessionRef = useRef(0);
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      savedBackendSessionRef.current += 1;
      if (restored) sessionStorage.removeItem(pendingPairingKey);
      setRestored(null);
      setIsAddingSavedBackend(false);
      setSavedBackendHost(initialPrefill?.host ?? "");
      setLocalName("");
      setSendTasks(true);
      setSavedBackendPairingCode("");
    }
    onOpenChange(nextOpen);
  };
  const handleAddSavedBackend = async (draft: PairingDraft) => {
    setIsAddingSavedBackend(true);
    onErrorChange(null);
    const session = savedBackendSessionRef.current;
    let fields: ReturnType<typeof parseRemotePairingFields>;
    try {
      fields = parseRemotePairingFields(draft);
      const origin = new URL(resolveRemotePairingTarget(fields).httpBaseUrl).origin;
      if (!directory.includes(origin)) {
        if (!(await directory.add(origin))) {
          return fail(
            { message: gt`Couldn't allow this address on the workstation serving this page.` },
            hostInput,
          );
        }
        if (session !== savedBackendSessionRef.current) {
          setIsAddingSavedBackend(false);
          return;
        }
        // A response header sets the page policy. The code crosses one reload in this tab only.
        sessionStorage.setItem(pendingPairingKey, JSON.stringify({ ...draft, ...fields }));
        window.location.reload();
        return;
      }
    } catch (error) {
      return fail(
        {
          message:
            error instanceof Error
              ? (thrownErrorMessage(error, m) ?? error.message)
              : gt`Couldn't add the workstation.`,
        },
        draft.host.trim() && !draft.pairingCode.trim() ? pairingCodeInput : hostInput,
      );
    }

    await finishPairing({ ...draft, ...fields }, false);
  };

  const finishPairing = async (draft: PairingDraft, resumed: boolean) => {
    const session = savedBackendSessionRef.current;
    const address = resolveRemotePairingTarget(draft).httpBaseUrl;
    const expected = draft.route ?? draft.prefill;
    const result = await connectPairing({
      host: draft.host,
      pairingCode: draft.pairingCode,
      ...(!draft.route && draft.localName.trim() ? { localName: draft.localName.trim() } : {}),
      ...(expected ? { expectedEnvironmentId: expected.environmentId } : {}),
    });
    if (result._tag === "Failure") {
      if (resumed) await directory.remove([new URL(address).origin]);
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        const detail =
          error instanceof Error
            ? (thrownErrorMessage(error, m) ?? error.message)
            : gt`Couldn't add the workstation.`;
        if (session === savedBackendSessionRef.current) {
          const unreachable =
            isConnectionTransientError(error) &&
            (error.reason === "network" || error.reason === "timeout");
          fail(
            unreachable
              ? {
                  message: gt`This device cannot reach that address. Check that z3code is running there.`,
                  detail,
                }
              : { message: detail },
            unreachable ? hostInput : pairingCodeInput,
          );
        } else {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt`Couldn't add the workstation`,
              description: detail,
            }),
          );
        }
      }
      setIsAddingSavedBackend(false);
      return;
    }

    if (session !== savedBackendSessionRef.current) {
      setIsAddingSavedBackend(false);
      return;
    }
    const linked =
      !draft.route && draft.sendTasks && onLink ? await onLink(result.value, address) : null;
    handleOpenChange(false);
    toastManager.add(
      draft.route
        ? {
            type: "success",
            title: gt`Route added`,
            description: gt`${{ environment: draft.route.label }} now has another way to connect.`,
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
                : gt`This browser connects to it from now on.`,
            },
    );
    setIsAddingSavedBackend(false);
  };

  const resumePairing = useEffectEvent((draft: PairingDraft) => {
    void finishPairing(draft, true);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- consume the one-time code only once the new policy and session are ready
  useEffect(() => {
    if (!restored || !canPair || !directory.ready || !sessionStorage.getItem(pendingPairingKey))
      return;
    sessionStorage.removeItem(pendingPairingKey);
    resumePairing(restored);
  }, [canPair, directory.ready, restored]);

  const handleSavedBackendHostChange = (value: string) => {
    const link = parsePairingLink(value);
    setSavedBackendHost(link?.host ?? value);
    if (link) setSavedBackendPairingCode(link.pairingCode);
  };
  const handleSavedBackendPairingCodeChange = (value: string) => {
    const link = parsePairingLink(value);
    setSavedBackendPairingCode(link?.pairingCode ?? value);
    // An address that was already entered may be the only one this browser reaches.
    if (link && savedBackendHost.trim() === "") setSavedBackendHost(link.host);
  };
  const canSubmit = canPair && directory.ready && !isAddingSavedBackend;
  const renderRemoteFields = () => (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-foreground">
            <T>Pairing link or address</T>
          </span>
          <Input
            ref={hostInput}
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
            ref={pairingCodeInput}
            value={savedBackendPairingCode}
            onChange={(event) => handleSavedBackendPairingCodeChange(event.target.value)}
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
            placeholder={prefill?.label ?? gt`Use the workstation's name`}
            maxLength={ENVIRONMENT_NAME_MAX_LENGTH}
            disabled={isAddingSavedBackend}
          />
        </label>
      ) : null}
    </div>
  );
  const renderRemoteModeBody = () => (
    <form
      id={formId}
      className="flex flex-col gap-4"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSubmit) return;
        void handleAddSavedBackend({
          host: savedBackendHost,
          pairingCode: savedBackendPairingCode,
          localName,
          sendTasks: sendTasks && !!onLink,
          route: routeTarget
            ? { environmentId: routeTarget.environmentId, label: routeTarget.label }
            : null,
          prefill: prefill ?? null,
        });
      }}
    >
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
              <T>Lets agents here work there. Each task asks for approval first.</T>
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
      {error ? (
        <div role="alert">
          <p className="text-sm text-destructive">{error.message}</p>
          {error.detail ? (
            <SettingsFoldedText summary={gt`Details`}>{error.detail}</SettingsFoldedText>
          ) : null}
        </div>
      ) : null}
    </form>
  );
  return (
    <Dialog open={open || restored !== null} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          <Button
            size="sm"
            variant="outline"
            aria-label={gt`Add workstation`}
            {...SETTINGS_ADD_PROPS}
          >
            <PlusIcon />
            <span className="max-sm:sr-only">
              <T>Add workstation</T>
            </span>
          </Button>
        }
      />
      <DialogPopup className="max-w-lg">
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
              ? gt`Pair it again over another address, such as its LAN address.`
              : prefill
                ? gt`Create a pairing code on ${{ environment: prefill.label }}, in its Settings → Sharing & access or with z3code pair, and enter it here.`
                : gt`Paste a link from the other workstation, or enter its address and code. This browser connects to it directly.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>{renderRemoteModeBody()}</DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button form={formId} type="submit" disabled={!canSubmit}>
            {isAddingSavedBackend ? gt`Adding…` : routeTarget ? gt`Add route` : gt`Add workstation`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
