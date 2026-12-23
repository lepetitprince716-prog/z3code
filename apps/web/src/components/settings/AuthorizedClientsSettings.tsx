import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m as resolveMessage } from "~/i18n/messages";
import { AUTH_SCOPE_OPTIONS as PAIRING_SCOPE_OPTIONS } from "@t3tools/shared/authScopeOptions";
import {
  BotIcon,
  GlobeIcon,
  LinkIcon,
  type LucideIcon,
  MonitorIcon,
  PlusIcon,
  SmartphoneIcon,
  TabletIcon,
} from "lucide-react";
import { memo, useId, useRef, useState } from "react";
import { part, plural, T, useGT, useMessages } from "gt-react";
import {
  AuthAccessWriteScope,
  AuthInstructionsManageScope,
  type AuthEnvironmentScope,
  type AuthGrantScope,
  type AuthPairingCredentialResult,
  type EnvironmentId,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

import { requestConfirmDialog } from "../../confirmDialog";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useClientSettings } from "../../hooks/useSettings";
import { formatExpiresInLabel } from "../../timestampFormat";

import {
  canRevokeOtherClients,
  clientSessionStatus,
  PAIRING_PRESETS,
  type PairingPreset,
  togglePairingScopeSelection,
} from "./ConnectionsSettings.logic";
import { useNowSecond } from "../../hooks/useNowSecond";
import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogFooter,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { QRCodeSvg } from "../ui/qr-code";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import {
  type ServerClientSessionRecord,
  type ServerPairingLinkRecord,
} from "~/environments/primary";
import { authEnvironment } from "~/state/auth";
import { readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { Radio, RadioGroup } from "../ui/radio-group";
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsListRow } from "./SettingsListRow";
import { SETTINGS_ADD_PROPS } from "./settingsItemFocus";
import { SettingsLongList } from "./SettingsLongList";
import { formatAccessTimestamp, resolveCurrentOriginPairingUrl } from "./ConnectionsSettings.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** What a client may do, by name, in the words the link dialog uses. */
function AccessScopes({ scopes }: { readonly scopes: ReadonlyArray<AuthEnvironmentScope> }) {
  const m = useMessages();
  const known = PAIRING_SCOPE_OPTIONS.filter(({ scope }) => scopes.includes(scope));
  return (
    <ul className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-foreground">
      {known.map(({ scope, title }) => (
        <li key={scope}>{m(title)}</li>
      ))}
    </ul>
  );
}

const DEVICE_ICONS: Record<ServerClientSessionRecord["client"]["deviceType"], LucideIcon> = {
  desktop: MonitorIcon,
  mobile: SmartphoneIcon,
  tablet: TabletIcon,
  bot: BotIcon,
  unknown: GlobeIcon,
};

async function confirmRevoking(message: string, confirmLabel: string) {
  return (
    (await requestConfirmDialog(message, { variant: "destructive", confirmLabel })) ??
    window.confirm(message)
  );
}

type PairingLinkListRowProps = {
  pairingLink: ServerPairingLinkRecord;
  credential: string | undefined;
  defaultShareOpen: boolean;
  /** Whether this page is served by the environment the link pairs with. */
  servedByEnvironment: boolean;
  revokingPairingLinkId: string | null;
  onRevoke: (id: string) => void;
  canRevoke: boolean;
};

const PairingLinkListRow = memo(function PairingLinkListRow({
  pairingLink,
  credential,
  defaultShareOpen,
  servedByEnvironment,
  revokingPairingLinkId,
  onRevoke,
  canRevoke,
}: PairingLinkListRowProps) {
  const gt = useGT();
  const m = useMessages();
  const nowMs = useNowSecond();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const expiresAtMs = new Date(pairingLink.expiresAt).getTime();
  const [isRevealDialogOpen, setIsRevealDialogOpen] = useState(false);
  const [open, setOpen] = useState(defaultShareOpen);

  const currentOriginPairingUrl = credential ? resolveCurrentOriginPairingUrl(credential) : null;
  const shareablePairingUrl = servedByEnvironment ? currentOriginPairingUrl : null;
  const [failedCopyValue, setFailedCopyValue] = useState<string | null>(null);
  const revealValue = failedCopyValue ?? shareablePairingUrl ?? credential ?? "";
  const isRevealValueUrl = revealValue !== credential;
  const canCopyToClipboard =
    typeof window !== "undefined" &&
    window.isSecureContext &&
    navigator.clipboard?.writeText != null;

  const { copyToClipboard } = useCopyToClipboard<{
    value: string;
    kind: "code" | "link";
  }>({
    onError: (error, { value, kind }) => {
      // Captured per attempt so concurrent copies cannot make the dialog
      // reveal a different value than the one that failed.
      setFailedCopyValue(value);
      setIsRevealDialogOpen(true);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: canCopyToClipboard
            ? kind === "link"
              ? gt`Couldn't copy pairing URL`
              : gt`Couldn't copy pairing code`
            : gt`Clipboard copy unavailable`,
          description: canCopyToClipboard ? error.message : gt`Showing the full value instead.`,
        }),
      );
    },
  });

  const copyPairingValue = (value: string, kind: "code" | "link") => {
    copyToClipboard(value, { value, kind });
  };

  const handleCopyCode = () => {
    if (credential) copyPairingValue(credential, "code");
  };

  const expiresAbsolute = formatAccessTimestamp(pairingLink.expiresAt, timestampFormat);

  const primaryLabel = pairingLink.label ?? gt`Pairing link`;
  const confirmAndRevoke = async () => {
    const question = pairingLink.label
      ? gt`Revoke the pairing link “${{ name: pairingLink.label }}”?`
      : gt`Revoke this pairing link?`;
    const message = `${question}\n${gt`Nobody can connect with it afterwards.`}`;
    if (await confirmRevoking(message, gt`Revoke`)) onRevoke(pairingLink.id);
  };
  if (expiresAtMs <= nowMs) {
    return null;
  }

  return (
    <SettingsListRow
      icon={<LinkIcon />}
      title={primaryLabel}
      subtitle={
        <SharedTooltipTrigger render={<span />} label={expiresAbsolute}>
          {formatExpiresInLabel(pairingLink.expiresAt, nowMs, m)}
        </SharedTooltipTrigger>
      }
      expanded={open}
      onOpen={() => setOpen((current) => !current)}
      detail={
        open ? (
          <div className="grid gap-4">
            {shareablePairingUrl !== null ? (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                <div className="w-fit shrink-0 rounded-lg bg-white p-3">
                  <QRCodeSvg
                    value={shareablePairingUrl}
                    size={144}
                    level="M"
                    marginSize={1}
                    title={gt`Pairing link. Scan to open on another device`}
                  />
                </div>
                <div className="grid min-w-0 flex-1 gap-3">
                  <code className="text-xs wrap-anywhere text-muted-foreground select-text">
                    {shareablePairingUrl}
                  </code>
                  {canCopyToClipboard ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => copyPairingValue(shareablePairingUrl, "link")}
                      >
                        <T>Copy link</T>
                      </Button>
                      <Button size="sm" variant="ghost-muted" onClick={handleCopyCode}>
                        <T>Copy code only</T>
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="text-xs text-pretty text-muted-foreground">
                {credential ? (
                  <T>
                    This page is open on an address other devices cannot reach. Copy the code and
                    enter it there with this workstation's own address.
                  </T>
                ) : (
                  <T>The link can only be shared where it was created. Create a new one here.</T>
                )}
              </p>
            )}
            <AccessScopes scopes={pairingLink.scopes} />
          </div>
        ) : null
      }
    >
      <Dialog
        open={credential !== undefined && isRevealDialogOpen}
        onOpenChange={(open) => {
          setIsRevealDialogOpen(open);
          if (!open) setFailedCopyValue(null);
        }}
      >
        {!credential ? null : canCopyToClipboard ? (
          shareablePairingUrl ? null : (
            <Button size="sm" variant="outline" onClick={handleCopyCode}>
              <T>Copy code</T>
            </Button>
          )
        ) : (
          <DialogTrigger render={<Button size="sm" variant="outline" />}>
            {shareablePairingUrl ? gt`Show link` : gt`Show code`}
          </DialogTrigger>
        )}
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>{isRevealValueUrl ? gt`Pairing link` : gt`Pairing code`}</DialogTitle>
            <DialogDescription>
              {isRevealValueUrl
                ? gt`This browser cannot copy here. Select the link, or scan the code with the other device.`
                : gt`This browser cannot copy here. Select the code and enter it on the other device.`}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <Textarea
              readOnly
              value={revealValue}
              rows={isRevealValueUrl ? 4 : 3}
              onFocus={(event) => event.currentTarget.select()}
              onClick={(event) => event.currentTarget.select()}
            />
            {isRevealValueUrl ? (
              <div className="flex justify-center rounded-lg bg-white p-4">
                <QRCodeSvg
                  value={revealValue}
                  size={132}
                  level="M"
                  marginSize={2}
                  title={gt`Pairing link. Scan to open on another device`}
                />
              </div>
            ) : null}
          </DialogPanel>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsRevealDialogOpen(false)}>
              <T>Done</T>
            </Button>
            {canCopyToClipboard ? (
              <Button variant="outline" onClick={handleCopyCode}>
                <T>Copy code</T>
              </Button>
            ) : null}
          </DialogFooter>
        </DialogPopup>
      </Dialog>
      {canRevoke ? (
        <Button
          size="sm"
          variant="ghost-muted"
          disabled={revokingPairingLinkId === pairingLink.id}
          onClick={() => void confirmAndRevoke()}
        >
          {revokingPairingLinkId === pairingLink.id ? gt`Revoking…` : gt`Revoke`}
        </Button>
      ) : null}
    </SettingsListRow>
  );
});

type ConnectedClientListRowProps = {
  clientSession: ServerClientSessionRecord;
  revokingClientSessionId: string | null;
  onRevokeSession: (sessionId: ServerClientSessionRecord["sessionId"]) => void;
  canRevoke: boolean;
};

const ConnectedClientListRow = memo(function ConnectedClientListRow({
  clientSession,
  revokingClientSessionId,
  onRevokeSession,
  canRevoke,
}: ConnectedClientListRowProps) {
  const gt = useGT();
  const m = useMessages();
  const nowMs = useNowSecond();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const lastConnectedAt = clientSession.lastConnectedAt;
  const [open, setOpen] = useState(false);
  const DeviceIcon = DEVICE_ICONS[clientSession.client.deviceType];
  const deviceInfo = [
    clientSession.client.os,
    clientSession.client.browser,
    clientSession.client.ipAddress,
  ].filter(Boolean);
  const primaryLabel =
    clientSession.client.label ??
    ([clientSession.client.os, clientSession.client.browser].filter(Boolean).join(" · ") ||
      clientSession.subject);
  const confirmAndRevoke = async () => {
    const message = `${gt`Revoke the access of “${{ name: primaryLabel }}”?`}\n${gt`It needs a new pairing link to connect again.`}`;
    if (await confirmRevoking(message, gt`Revoke`)) onRevokeSession(clientSession.sessionId);
  };

  return (
    <SettingsListRow
      icon={<DeviceIcon />}
      title={primaryLabel}
      titleSuffix={
        clientSession.current ? (
          <span className="shrink-0 text-xs text-muted-foreground">
            <T>This device</T>
          </span>
        ) : null
      }
      subtitle={clientSessionStatus(clientSession, nowMs, m)}
      expanded={open}
      onOpen={() => setOpen((current) => !current)}
      detail={
        open ? (
          <div className="grid gap-3">
            {deviceInfo.length > 0 ? (
              <p className="text-xs wrap-anywhere text-muted-foreground select-text">
                {deviceInfo.join(" · ")}
              </p>
            ) : null}
            {lastConnectedAt ? (
              <p className="text-xs text-muted-foreground">
                {gt`Last connected at ${{ time: formatAccessTimestamp(lastConnectedAt, timestampFormat) }}`}
              </p>
            ) : null}
            <AccessScopes scopes={clientSession.scopes} />
          </div>
        ) : null
      }
    >
      {canRevoke && !clientSession.current ? (
        <Button
          size="sm"
          variant="ghost-muted"
          disabled={revokingClientSessionId === clientSession.sessionId}
          onClick={() => void confirmAndRevoke()}
        >
          {revokingClientSessionId === clientSession.sessionId ? gt`Revoking…` : gt`Revoke`}
        </Button>
      ) : null}
    </SettingsListRow>
  );
});

function AccessOption({
  value,
  title,
  description,
}: {
  readonly value: string;
  readonly title: string;
  readonly description?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <span className="flex h-5 items-center">
        <Radio value={value} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{title}</span>
        {description ? (
          <span className="block text-xs text-muted-foreground">{description}</span>
        ) : null}
      </span>
    </label>
  );
}

type AuthorizedClientsHeaderActionProps = {
  environmentId: EnvironmentId;
  onPairingLinkCreated: (result: AuthPairingCredentialResult) => void;
  delegatableScopes: ReadonlyArray<AuthEnvironmentScope>;
};

export const AuthorizedClientsHeaderAction = memo(function AuthorizedClientsHeaderAction({
  environmentId,
  onPairingLinkCreated,
  delegatableScopes,
}: AuthorizedClientsHeaderActionProps) {
  const gt = useGT();
  const m = useMessages();
  const createPairingCredential = useAtomCommand(authEnvironment.createPairingCredential, {
    reportFailure: false,
  });
  const [dialogOpen, setDialogOpen] = useState(false);
  const pairingDialogSessionRef = useRef(0);
  const [pairingLabel, setPairingLabel] = useState("");
  const [pairingScopes, setPairingScopes] = useState<PairingPreset | ReadonlyArray<AuthGrantScope>>(
    "standard",
  );
  const chosenScopes: ReadonlyArray<AuthGrantScope> =
    typeof pairingScopes === "string" ? PAIRING_PRESETS[pairingScopes] : pairingScopes;
  const selectedScopes = chosenScopes.filter((scope) => delegatableScopes.includes(scope));
  const access = typeof pairingScopes === "string" ? pairingScopes : "custom";
  const accessLabelId = useId();
  const [isCreatingPairingLink, setIsCreatingPairingLink] = useState(false);

  const handlePairingDialogOpenChange = (open: boolean) => {
    setDialogOpen(open);
    if (!open) {
      pairingDialogSessionRef.current += 1;
      setPairingLabel("");
      setPairingScopes("standard");
    }
  };

  const handleCreatePairingLink = async () => {
    if (
      selectedScopes.length === 0 ||
      !readEnvironmentScope(environmentId, AuthAccessWriteScope) ||
      !selectedScopes.every((scope) => readEnvironmentScope(environmentId, scope))
    )
      return;
    const dialogSession = pairingDialogSessionRef.current;
    setIsCreatingPairingLink(true);
    const trimmedLabel = pairingLabel.trim();
    const result = await createPairingCredential({
      environmentId,
      input: { ...(trimmedLabel ? { label: trimmedLabel } : {}), scopes: selectedScopes },
    });
    if (result._tag === "Success") {
      onPairingLinkCreated(result.value);
      if (dialogSession === pairingDialogSessionRef.current) {
        handlePairingDialogOpenChange(false);
      }
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message =
        error instanceof Error
          ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
          : gt`Couldn't create the link.`;
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't create the link`,
          description: message,
        }),
      );
    }
    setIsCreatingPairingLink(false);
  };

  const togglePairingScope = (scope: AuthGrantScope, checked: boolean) => {
    setPairingScopes(togglePairingScopeSelection(selectedScopes, scope, checked));
  };

  return (
    <Dialog open={dialogOpen} onOpenChange={handlePairingDialogOpenChange}>
      <DialogTrigger
        render={
          <Button size="sm" variant="outline" {...SETTINGS_ADD_PROPS}>
            <PlusIcon />
            <T>Create link</T>
          </Button>
        }
      />
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            <T>Create pairing link</T>
          </DialogTitle>
          <DialogDescription>
            <T>Works once, on one device.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-foreground">
              <T>Name (optional)</T>
            </span>
            <Input
              value={pairingLabel}
              onChange={(event) => setPairingLabel(event.target.value)}
              placeholder={gt`e.g. Living room iPad`}
              disabled={isCreatingPairingLink}
              autoFocus
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                if (event.keyCode === 229) return;
                event.preventDefault();
                if (selectedScopes.length > 0) void handleCreatePairingLink();
              }}
            />
          </label>
          <div className="grid gap-2">
            <h3 id={accessLabelId} className="text-xs font-medium text-foreground">
              <T>What the device may do</T>
            </h3>
            <RadioGroup
              aria-labelledby={accessLabelId}
              value={access}
              disabled={isCreatingPairingLink}
              onValueChange={(next) =>
                setPairingScopes(
                  next === "standard" || next === "read-only" ? next : [...selectedScopes],
                )
              }
            >
              <AccessOption
                value="standard"
                title={gt({ context: "standard permission preset" })`Standard`}
                description={
                  delegatableScopes.includes(AuthInstructionsManageScope)
                    ? gt`Work here as you do, except edit instruction files. It can also let other devices in or shut them out.`
                    : gt`Work here as you do, and let other devices in or shut them out.`
                }
              />
              <AccessOption
                value="read-only"
                title={gt`Read only`}
                description={gt`See threads, files, terminals, usage and diagnostics. It can't change anything.`}
              />
              <AccessOption
                value="custom"
                title={gt({
                  context: "permission preset, opens the full list",
                })`Choose permissions`}
              />
            </RadioGroup>
            {access === "custom" ? (
              <div className="rounded-lg bg-muted p-1">
                {PAIRING_SCOPE_OPTIONS.filter(({ scope }) => delegatableScopes.includes(scope)).map(
                  ({ scope, title, description }) => (
                    <label
                      key={scope}
                      className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2 transition-colors duration-120 hover:bg-accent"
                    >
                      <Checkbox
                        className="mt-0.5"
                        checked={selectedScopes.includes(scope)}
                        disabled={isCreatingPairingLink}
                        onCheckedChange={(checked) => togglePairingScope(scope, checked === true)}
                      />
                      <span className="min-w-0">
                        <span className="block text-sm text-foreground">{m(title)}</span>
                        <span className="block text-xs text-muted-foreground">
                          {m(description)}
                        </span>
                      </span>
                    </label>
                  ),
                )}
              </div>
            ) : null}
            {selectedScopes.length === 0 ? (
              <p className="text-xs text-destructive">
                <T>Select at least one permission.</T>
              </p>
            ) : access === "custom" && selectedScopes.includes(AuthAccessWriteScope) ? (
              <p className="text-xs text-warning-foreground">
                <T>It can also let other devices in, or shut them out.</T>
              </p>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={isCreatingPairingLink}
            onClick={() => handlePairingDialogOpenChange(false)}
          >
            <T>Cancel</T>
          </Button>
          <Button
            disabled={isCreatingPairingLink || selectedScopes.length === 0}
            onClick={() => void handleCreatePairingLink()}
          >
            {isCreatingPairingLink ? gt`Creating…` : gt`Create link`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
});

/** Ends every other device's access at once, so it says how many before it does. */
export function RevokeOtherClientsButton({
  clientSessions,
  isRevoking,
  onRevoke,
}: {
  /** Null when this client may not see who is connected. */
  readonly clientSessions: ReadonlyArray<ServerClientSessionRecord> | null;
  readonly isRevoking: boolean;
  readonly onRevoke: () => void;
}) {
  const gt = useGT();
  if (!canRevokeOtherClients(clientSessions)) return null;
  const count = clientSessions?.filter((session) => !session.current).length;
  const confirmAndRevoke = async () => {
    const question =
      count === undefined
        ? gt`Revoke the access of every other device?`
        : gt`${plural(
            { count },
            {
              one: part`Revoke the access of ${{ count }} other device?`,
              other: part`Revoke the access of ${{ count }} other devices?`,
            },
          )}`;
    const message = `${question}\n${gt`Each one needs a new pairing link to connect again.`}`;
    if (await confirmRevoking(message, gt`Revoke`)) onRevoke();
  };
  return (
    <div className="flex justify-end px-3 py-2">
      <Button
        size="sm"
        variant="destructive-outline"
        disabled={isRevoking}
        onClick={() => void confirmAndRevoke()}
      >
        {isRevoking ? gt`Revoking…` : gt`Revoke others`}
      </Button>
    </div>
  );
}

type PairingClientsListProps = {
  servedByEnvironment: boolean;
  isLoading: boolean;
  pairingLinks: ReadonlyArray<ServerPairingLinkRecord>;
  createdPairingCredentials: ReadonlyMap<string, string>;
  sharedPairingLinkId: string | null;
  clientSessions: ReadonlyArray<ServerClientSessionRecord>;
  revokingPairingLinkId: string | null;
  revokingClientSessionId: string | null;
  onRevokePairingLink: (id: string) => void;
  onRevokeClientSession: (sessionId: ServerClientSessionRecord["sessionId"]) => void;
  canRevoke: boolean;
};

export const PairingClientsList = memo(function PairingClientsList({
  servedByEnvironment,
  isLoading,
  pairingLinks,
  createdPairingCredentials,
  sharedPairingLinkId,
  clientSessions,
  revokingPairingLinkId,
  revokingClientSessionId,
  onRevokePairingLink,
  onRevokeClientSession,
  canRevoke,
}: PairingClientsListProps) {
  const gt = useGT();
  return (
    <>
      {pairingLinks.map((pairingLink) => (
        <PairingLinkListRow
          key={pairingLink.id}
          pairingLink={pairingLink}
          credential={createdPairingCredentials.get(pairingLink.id)}
          defaultShareOpen={pairingLink.id === sharedPairingLinkId}
          servedByEnvironment={servedByEnvironment}
          revokingPairingLinkId={revokingPairingLinkId}
          onRevoke={onRevokePairingLink}
          canRevoke={canRevoke}
        />
      ))}

      <SettingsLongList
        rows={clientSessions.map((clientSession) => (
          <ConnectedClientListRow
            key={clientSession.sessionId}
            clientSession={clientSession}
            revokingClientSessionId={revokingClientSessionId}
            onRevokeSession={onRevokeClientSession}
            canRevoke={canRevoke}
          />
        ))}
      />

      {pairingLinks.length === 0 && clientSessions.length === 0 && !isLoading ? (
        <SettingsEmpty
          title={gt`Nobody else is connected`}
          description={gt`Create a link to open this workstation on another device.`}
        />
      ) : null}
    </>
  );
});
