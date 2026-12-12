import { errorDisplayMessage, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m as resolveMessage } from "~/i18n/messages";

import { SessionPermissions } from "./SessionPermissions";
import { useSearch } from "@tanstack/react-router";
import { ChevronRightIcon, EllipsisIcon, PencilIcon, PinIcon, PinOffIcon } from "lucide-react";

import { Fragment, type ReactNode, useState } from "react";
import { T, useGT, useMessages, plural, part } from "gt-react";
import {
  AuthAccessReadScope,
  AuthAccessWriteScope,
  AuthEnvironmentMaintainScope,
  type AuthClientSession,
  type AuthPairingLink,
  type AuthPairingCredentialResult,
  EnvironmentId,
  resolveEnvironmentMachineKind,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

import { isPinnedSectionBoundary } from "../../hooks/useEnvironmentPin";
import { settingsScopeEnvironmentLabel } from "./settingsScopeAxis";
import { useAccessEnvironment } from "./useAccessEnvironment";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { EnvironmentIconMenu } from "./EnvironmentIconPicker";
import { RenameEnvironmentDialog } from "./RenameEnvironmentDialog";
import { FoldedSettingsSection } from "./FoldedSettingsSection";
import { EnvironmentsMap } from "./EnvironmentsMap";
import { LinkedEnvironmentsSettings, WorkstationLinkSettings } from "./LinkedEnvironmentsSettings";
import type { AddEnvironmentPrefill } from "./AddEnvironmentDialog";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { linkPairedWorkstation, usePeerLinkHosts } from "~/state/peerLinks";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Button } from "../ui/button";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { type ServerClientSessionRecord } from "~/environments/primary";

import { authEnvironment } from "~/state/auth";
import { environmentCatalog } from "~/connection/catalog";
import { connectionRoutes } from "@t3tools/client-runtime/connection";
import { routeOrigins, useWorkstationDirectory } from "./useWorkstationDirectory";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentSessionState,
} from "~/state/session";
import { useEnvironmentQuery } from "~/state/query";
import {
  type EnvironmentPresentation,
  useEnvironment,
  useEnvironments,
  usePrimaryEnvironment,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { requestConfirmDialog } from "~/confirmDialog";
import { useSetEnvironmentPinned } from "~/hooks/useEnvironmentPin";
import { useAtomCommand } from "../../state/use-atom-command";

import {
  sortDesktopPairingLinks,
  summarizeAuthorizedClients,
  sortDesktopClientSessions,
  toDesktopPairingLinkRecord,
  toDesktopClientSessionRecord,
  isServerNetworkAccessible,
} from "./ConnectionsSettings.logic";
import { AuthorizedClientsHeaderAction, PairingClientsList } from "./AuthorizedClientsSettings";
import { ITEM_ROW_CLASSNAME } from "./itemRows";
import {
  EmptyRemoteEnvironments,
  LocalEnvironmentMcpUrlRow,
  SavedBackendListRow,
} from "./SavedEnvironmentRows";
import { AddEnvironmentDialog } from "./AddEnvironmentDialog";

/** Environments lists the machines this app connects to; access covers who may reach one of them. */
export function ConnectionsSettings({ view }: { readonly view: "environments" | "access" }) {
  const primaryId = usePrimaryEnvironmentId();
  return view === "access" ? (
    <AccessSettings />
  ) : (
    <ConnectionsSettingsContent
      key={primaryId}
      view="environments"
      accessEnvironmentId={primaryId}
    />
  );
}

function AccessSettings() {
  const gt = useGT();
  // A link that names an environment, such as the MCP wizard's, opens the page on it. The
  // settings layout remounts this page when the link changes.
  const linkedEnvironmentId = useSearch({
    strict: false,
    select: (search) =>
      typeof search.machine === "string" ? EnvironmentId.make(search.machine) : null,
  });
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState(linkedEnvironmentId);
  const { candidates, environment: accessEnvironment } =
    useAccessEnvironment(selectedEnvironmentId);
  const accessEnvironmentId = accessEnvironment?.environmentId ?? null;
  const picker =
    candidates.length > 1 && accessEnvironmentId !== null ? (
      <div className="flex min-w-0 items-center gap-1.5 px-3 text-sm text-muted-foreground sm:px-4">
        <span className="shrink-0">
          <T>Showing access for</T>
        </span>
        <Select
          value={accessEnvironmentId}
          onValueChange={(next) => {
            if (next !== null) setSelectedEnvironmentId(next);
          }}
        >
          <SelectTrigger size="sm" className="w-auto max-w-72" aria-label={gt`Environment`}>
            <SelectValue>
              {(value: EnvironmentId) => {
                const environment = candidates.find(
                  (candidate) => candidate.environmentId === value,
                );
                return environment ? settingsScopeEnvironmentLabel(environment, candidates) : null;
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            {candidates.map((environment) => (
              <SelectItem
                hideIndicator
                key={environment.environmentId}
                value={environment.environmentId}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <EnvironmentMachineIcon
                    aria-hidden
                    kind={resolveEnvironmentMachineKind(environment.serverConfig)}
                    className="size-3.5 shrink-0"
                  />
                  <span className="min-w-0 truncate">
                    {settingsScopeEnvironmentLabel(environment, candidates)}
                  </span>
                  {environment.connection.phase !== "connected" ? (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      <T>Offline</T>
                    </span>
                  ) : null}
                </span>
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
    ) : null;
  // Keyed so pairing credentials and pending work never carry over to another environment.
  return (
    <ConnectionsSettingsContent
      key={accessEnvironmentId ?? "none"}
      view="access"
      accessEnvironmentId={accessEnvironmentId}
      accessEnvironmentPicker={picker}
    />
  );
}

function ConnectionsSettingsContent({
  view,
  accessEnvironmentId,
  accessEnvironmentPicker = null,
}: {
  readonly view: "environments" | "access";
  readonly accessEnvironmentId: EnvironmentId | null;
  readonly accessEnvironmentPicker?: ReactNode;
}) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const { environments } = useEnvironments();
  const primaryEnvironment = usePrimaryEnvironment();
  const directory = useWorkstationDirectory();
  const peerLinkHosts = usePeerLinkHosts();
  const canLinkFromPrimary = useEnvironmentScope(
    primaryEnvironment?.environmentId ?? null,
    AuthAccessWriteScope,
  );
  const removeEnvironment = useAtomCommand(environmentCatalog.remove, { reportFailure: false });
  const endSession = useAtomCommand(authEnvironment.endSession, { reportFailure: false });
  const setEnvironmentEnabled = useAtomCommand(environmentCatalog.setEnabled, {
    reportFailure: false,
  });
  const handleSetEnvironmentPinned = useSetEnvironmentPinned();
  const primaryEnvironmentId = primaryEnvironment?.environmentId ?? null;
  const accessEnvironment = useEnvironment(accessEnvironmentId);
  // Pinned when the dialog opens, so a change of selection never renames another server.
  const [renameEnvironmentId, setRenameEnvironmentId] = useState<EnvironmentId | null>(null);
  const renameEnvironment = useEnvironment(renameEnvironmentId);
  const isPrimaryAccess =
    accessEnvironmentId !== null && accessEnvironmentId === primaryEnvironmentId;
  const accessSessionState = useEnvironmentSessionState(accessEnvironmentId);
  const currentSessionScopes = accessSessionState.data?.authenticated
    ? (accessSessionState.data.permissions ?? accessSessionState.data.scopes ?? null)
    : null;
  const currentAuthPolicy = accessSessionState.data?.auth.policy ?? null;
  const savedEnvironments = environments.filter(
    (environment) => environment.entry.target._tag !== "PrimaryConnectionTarget",
  );
  const hasPinnedListedEnvironments = savedEnvironments.some((environment) => environment.pinned);
  const [desktopAccessManagementMutationError, setDesktopAccessManagementMutationError] = useState<
    string | null
  >(null);
  const [createdPairingCredentials, setCreatedPairingCredentials] = useState<
    ReadonlyMap<string, string>
  >(() => new Map());
  const [newestPairingLinkId, setNewestPairingLinkId] = useState<string | null>(null);
  const handlePairingLinkCreated = (created: AuthPairingCredentialResult) => {
    setCreatedPairingCredentials((current) => new Map(current).set(created.id, created.credential));
    setNewestPairingLinkId(created.id);
  };
  const [revokingDesktopPairingLinkId, setRevokingDesktopPairingLinkId] = useState<string | null>(
    null,
  );
  const [revokingDesktopClientSessionId, setRevokingDesktopClientSessionId] = useState<
    string | null
  >(null);
  const [isRevokingOtherDesktopClients, setIsRevokingOtherDesktopClients] = useState(false);
  const [addBackendDialogOpen, setAddBackendDialogOpen] = useState(false);
  const [routeTarget, setRouteTarget] = useState<EnvironmentPresentation | null>(null);
  const [savedBackendError, setSavedBackendError] = useState<string | null>(null);
  const [addPrefill, setAddPrefill] = useState<AddEnvironmentPrefill | null>(null);
  const handleAddBackendDialogOpenChange = (open: boolean) => {
    setAddBackendDialogOpen(open);
    if (open) {
      setRouteTarget(null);
    } else {
      setSavedBackendError(null);
      setAddPrefill(null);
    }
  };
  const openAddRoute = (target: EnvironmentPresentation) => {
    setRouteTarget(target);
    setSavedBackendError(null);
    setAddBackendDialogOpen(true);
  };
  // A machine the map knows only through a link is paired as that machine, at its address.
  const openAddEnvironment = (target: AddEnvironmentPrefill) => {
    setRouteTarget(null);
    setSavedBackendError(null);
    setAddPrefill(target);
  };
  const roomForMap = useMediaQuery("md");
  const [pickedEnvironmentsView, setPickedEnvironmentsView] = useState<"map" | "list" | null>(null);
  const environmentsView = roomForMap ? (pickedEnvironmentsView ?? "list") : "list";
  const [removingSavedEnvironmentId, setRemovingSavedEnvironmentId] =
    useState<EnvironmentId | null>(null);
  const primaryServerConfig = primaryEnvironment?.serverConfig ?? null;
  const canReadAccess = useEnvironmentScope(accessEnvironmentId, AuthAccessReadScope);
  const canWriteAccess = useEnvironmentScope(accessEnvironmentId, AuthAccessWriteScope);
  const canMaintain = useEnvironmentScope(accessEnvironmentId, AuthEnvironmentMaintainScope);
  const canManageLocalBackend = isPrimaryAccess && canMaintain;
  const showsAccess = view === "access";
  const authAccessChanges = useEnvironmentQuery(
    canReadAccess && accessEnvironmentId !== null
      ? authEnvironment.accessChanges({
          environmentId: accessEnvironmentId,
          input: null,
        })
      : null,
    m,
  );
  const revokePairingLink = useAtomCommand(authEnvironment.revokePairingLink, {
    reportFailure: false,
  });
  const revokeClient = useAtomCommand(authEnvironment.revokeClient, { reportFailure: false });
  const revokeOtherClients = useAtomCommand(authEnvironment.revokeOtherClients, {
    reportFailure: false,
  });
  const desktopAccessManagementError =
    desktopAccessManagementMutationError ?? authAccessChanges.error;
  const isLoadingDesktopAccessManagement =
    authAccessChanges.isPending && authAccessChanges.data === null;
  const desktopPairingLinks = (() => {
    const event = authAccessChanges.data;
    if (event?.type !== "snapshot") return [];
    return sortDesktopPairingLinks(
      event.payload.pairingLinks.map((pairingLink: AuthPairingLink) =>
        toDesktopPairingLinkRecord(pairingLink),
      ),
    );
  })();
  const desktopClientSessions = (() => {
    const event = authAccessChanges.data;
    if (event?.type !== "snapshot") return [];
    return sortDesktopClientSessions(
      event.payload.clientSessions.map((clientSession: AuthClientSession) =>
        toDesktopClientSessionRecord(clientSession),
      ),
    );
  })();
  const handleRevokeDesktopPairingLink = async (id: string) => {
    if (
      accessEnvironmentId === null ||
      !readEnvironmentScope(accessEnvironmentId, AuthAccessWriteScope)
    )
      return;
    setRevokingDesktopPairingLinkId(id);
    setDesktopAccessManagementMutationError(null);
    const result = await revokePairingLink({ environmentId: accessEnvironmentId, input: { id } });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message =
        error instanceof Error
          ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
          : gt`Failed to revoke pairing link.`;
      setDesktopAccessManagementMutationError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not revoke pairing link`,
          description: message,
        }),
      );
    }
    setRevokingDesktopPairingLinkId(null);
  };

  const handleRevokeDesktopClientSession = async (
    sessionId: ServerClientSessionRecord["sessionId"],
  ) => {
    if (
      accessEnvironmentId === null ||
      !readEnvironmentScope(accessEnvironmentId, AuthAccessWriteScope)
    )
      return;
    setRevokingDesktopClientSessionId(sessionId);
    setDesktopAccessManagementMutationError(null);
    const result = await revokeClient({ environmentId: accessEnvironmentId, input: { sessionId } });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message =
        error instanceof Error
          ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
          : gt`Failed to revoke client access.`;
      setDesktopAccessManagementMutationError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not revoke client access`,
          description: message,
        }),
      );
    }
    setRevokingDesktopClientSessionId(null);
  };

  const handleRevokeOtherDesktopClients = async () => {
    if (
      accessEnvironmentId === null ||
      !readEnvironmentScope(accessEnvironmentId, AuthAccessWriteScope)
    )
      return;
    setIsRevokingOtherDesktopClients(true);
    setDesktopAccessManagementMutationError(null);
    const result = await revokeOtherClients({ environmentId: accessEnvironmentId, input: null });
    if (result._tag === "Success") {
      toastManager.add({
        type: "success",
        title:
          result.value === 1
            ? gt`Revoked 1 other client`
            : gt`${plural(
                { count: result.value },
                {
                  other: part`Revoked ${{ count: result.value }} clients`,
                },
              )}`,
        description: gt`Other paired clients will need a new pairing link before reconnecting.`,
      });
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message =
        error instanceof Error
          ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
          : gt`Failed to revoke other clients.`;
      setDesktopAccessManagementMutationError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not revoke other clients`,
          description: message,
        }),
      );
    }
    setIsRevokingOtherDesktopClients(false);
  };

  const handleSetSavedBackendEnabled = async (environmentId: EnvironmentId, enabled: boolean) => {
    setSavedBackendError(null);
    const result = await setEnvironmentEnabled({ environmentId, enabled });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message =
        error instanceof Error
          ? (errorDisplayMessage(error, resolveMessage) ?? error.message)
          : enabled
            ? gt`Failed to switch the backend on.`
            : gt`Failed to switch the backend off.`;
      setSavedBackendError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: enabled ? gt`Could not switch backend on` : gt`Could not switch backend off`,
          description: message,
        }),
      );
    }
  };

  const removeSavedBackend = async (environment: EnvironmentPresentation) => {
    const environmentId = environment.environmentId;
    setRemovingSavedEnvironmentId(environmentId);
    setSavedBackendError(null);
    // The row disappears as soon as the catalog changes. A reload then needs the new policy.
    await directory.remove(routeOrigins(connectionRoutes(environment.entry)));
    const result = await removeEnvironment(environmentId);
    setRemovingSavedEnvironmentId(null);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message =
        error instanceof Error
          ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
          : gt`Failed to remove backend.`;
      setSavedBackendError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not remove backend`,
          description: message,
        }),
      );
    }
  };

  const handleRemoveSavedBackend = async (environment: EnvironmentPresentation) => {
    const connected = environment.connection.phase === "connected";
    const confirmed = await requestConfirmDialog(
      connected
        ? gt`Remove ${{ environment: environment.label }}? This ends the pairing and clears cached threads on this device. Switch it off instead to keep it saved.`
        : gt`Forget ${{ environment: environment.label }} and its cached threads on this device? It is offline, so you’ll need to revoke this session on that workstation.`,
      { variant: "destructive" },
    );
    if (!confirmed) return;
    if (connected) {
      const ended = await endSession({ environmentId: environment.environmentId, input: null });
      if (ended._tag === "Failure") {
        if (isAtomCommandInterrupted(ended)) return;
        const forget = await requestConfirmDialog(
          gt`Could not confirm that the session ended on ${{ environment: environment.label }}. Forget it here anyway? You can revoke it on that workstation.`,
          { variant: "destructive" },
        );
        if (!forget) return;
      }
    }
    await removeSavedBackend(environment);
  };

  const newestPairingLink = desktopPairingLinks.find(
    (pairingLink) => pairingLink.id === newestPairingLinkId,
  );
  const renderPairingClientsList = (
    pairingLinks: typeof desktopPairingLinks,
    clientSessions: typeof desktopClientSessions,
  ) => (
    <PairingClientsList
      servedByEnvironment={isPrimaryAccess}
      isLoading={isLoadingDesktopAccessManagement}
      pairingLinks={pairingLinks}
      createdPairingCredentials={createdPairingCredentials}
      sharedPairingLinkId={newestPairingLinkId}
      clientSessions={clientSessions}
      revokingPairingLinkId={revokingDesktopPairingLinkId}
      revokingClientSessionId={revokingDesktopClientSessionId}
      onRevokePairingLink={handleRevokeDesktopPairingLink}
      onRevokeClientSession={handleRevokeDesktopClientSession}
      canRevoke={canWriteAccess}
    />
  );
  const renderAuthorizedClients = () => (
    <>
      {desktopAccessManagementError ? (
        <div className={ITEM_ROW_CLASSNAME}>
          <p className="text-xs text-destructive">{desktopAccessManagementError}</p>
        </div>
      ) : null}
      {renderPairingClientsList(desktopPairingLinks, desktopClientSessions)}
    </>
  );
  const isLocalBackendNetworkAccessible = isServerNetworkAccessible(currentAuthPolicy);

  const renderDisabledNetworkAccessRow = () => (
    <SettingsRow
      title={searchableSetting("network-access").title}
      description={
        isLocalBackendNetworkAccessible
          ? gt`Remote access is already configured. Change network exposure where the server starts.`
          : currentAuthPolicy === "loopback-browser"
            ? gt`Only this machine can connect. Restart with a non-loopback host for remote pairing.`
            : gt`Network exposure information is unavailable.`
      }
      control={
        currentAuthPolicy === "remote-reachable" || currentAuthPolicy === "loopback-browser" ? (
          <SharedTooltipTrigger
            render={
              <span className="inline-flex">
                <Switch
                  checked={isLocalBackendNetworkAccessible}
                  disabled
                  aria-label={gt`Enable network access`}
                />
              </span>
            }
            label={
              <>
                <T>
                  Network exposure changes restart the backend and must be controlled where the
                  server process is launched.
                </T>
              </>
            }
          />
        ) : undefined
      }
    />
  );

  const accessServerConfig = accessEnvironment?.serverConfig ?? null;
  const renameDialog = renameEnvironment ? (
    <RenameEnvironmentDialog
      open
      onOpenChange={(open) => {
        if (!open) setRenameEnvironmentId(null);
      }}
      target={{
        environmentId: renameEnvironment.environmentId,
        label: renameEnvironment.label,
        serverConfig:
          renameEnvironment.connection.phase === "connected"
            ? renameEnvironment.serverConfig
            : null,
      }}
    />
  ) : null;
  const clientsSection =
    accessEnvironmentId !== null && (canReadAccess || canWriteAccess) ? (
      <FoldedSettingsSection
        id="authorized-clients"
        title={showsAccess ? gt`Authorized clients` : gt`Pair with this workstation`}
        collapsedContent={
          canReadAccess && newestPairingLink
            ? renderPairingClientsList([newestPairingLink], [])
            : undefined
        }
        summary={summarizeAuthorizedClients(desktopClientSessions, desktopPairingLinks, m)}
        control={
          canWriteAccess ? (
            <AuthorizedClientsHeaderAction
              environmentId={accessEnvironmentId}
              delegatableScopes={currentSessionScopes ?? []}
              onPairingLinkCreated={handlePairingLinkCreated}
              clientSessions={
                canReadAccess &&
                authAccessChanges.error === null &&
                authAccessChanges.data?.type === "snapshot"
                  ? desktopClientSessions
                  : null
              }
              isRevokingOtherClients={isRevokingOtherDesktopClients}
              onRevokeOtherClients={handleRevokeOtherDesktopClients}
            />
          ) : undefined
        }
      >
        <ScrollArea
          scrollFade
          chainVerticalScroll
          className="max-h-[22.5rem]"
          data-testid="authorized-clients-scroll-area"
        >
          {canReadAccess ? (
            renderAuthorizedClients()
          ) : (
            <p className="px-4 py-3 text-xs text-muted-foreground">
              <T>This connection can create access links but cannot view authorized clients.</T>
            </p>
          )}
        </ScrollArea>
      </FoldedSettingsSection>
    ) : null;

  const primarySettings = (
    <>
      {accessEnvironmentPicker}
      {renameDialog}
      {accessEnvironmentId !== null ? (
        <>
          <SettingsSection
            {...searchableSetting("connections-environment")}
            title={accessEnvironment?.label ?? gt`Primary environment`}
            icon={
              <EnvironmentMachineIcon
                aria-hidden
                kind={
                  accessServerConfig ? resolveEnvironmentMachineKind(accessServerConfig) : "desktop"
                }
                className="size-4"
              />
            }
            headerAction={
              accessEnvironmentId !== null ? (
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost-muted"
                        size="icon-xs"
                        aria-label={gt`More actions for this machine`}
                      />
                    }
                  >
                    <EllipsisIcon className="size-3.5" />
                  </MenuTrigger>
                  <MenuPopup align="end">
                    {accessEnvironment ? (
                      <MenuItem
                        onClick={() =>
                          handleSetEnvironmentPinned(
                            accessEnvironment.environmentId,
                            !accessEnvironment.pinned,
                          )
                        }
                      >
                        {accessEnvironment.pinned ? <PinOffIcon /> : <PinIcon />}
                        {accessEnvironment.pinned
                          ? gt({ context: "verb, unpin an environment" })`Unpin`
                          : gt({ context: "verb, pin an environment" })`Pin`}
                      </MenuItem>
                    ) : null}
                    <EnvironmentIconMenu
                      environmentId={accessEnvironmentId}
                      serverConfig={accessServerConfig}
                    />
                    <MenuItem onClick={() => setRenameEnvironmentId(accessEnvironmentId)}>
                      <PencilIcon />
                      <T>Rename…</T>
                    </MenuItem>
                  </MenuPopup>
                </Menu>
              ) : null
            }
          >
            {canManageLocalBackend ? (
              <SettingsRow
                title={gt`Version`}
                description={
                  [
                    primaryServerConfig?.environment.serverVersion ?? null,
                    primaryEnvironment?.displayUrl ?? null,
                  ]
                    .filter((value): value is string => value !== null)
                    .join(" · ") || gt`Loading…`
                }
              />
            ) : null}
            {canManageLocalBackend ? renderDisabledNetworkAccessRow() : null}
            {isPrimaryAccess && accessEnvironment ? (
              <LocalEnvironmentMcpUrlRow entry={accessEnvironment.entry} />
            ) : null}
            {accessEnvironment ? (
              <details className="group px-3 sm:px-4">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  <T>Permissions</T>
                  <ChevronRightIcon
                    aria-hidden
                    className="size-3 text-muted-foreground group-open:rotate-90"
                  />
                </summary>
                <SessionPermissions
                  environmentId={accessEnvironment.environmentId}
                  connected={accessEnvironment.connection.phase === "connected"}
                />
              </details>
            ) : null}
          </SettingsSection>

          {clientsSection}
        </>
      ) : (
        <SettingsSection {...searchableSetting("connections-environment")}>
          <SettingsRow
            title={gt`No environment selected`}
            description={gt`Connect an environment to view its settings and access.`}
          />
        </SettingsSection>
      )}
    </>
  );

  if (showsAccess) return <SettingsPageContainer>{primarySettings}</SettingsPageContainer>;

  return (
    <SettingsPageContainer>
      <SettingsSection
        {...searchableSetting("remote-environments")}
        title="z3connect"
        titleAction={
          roomForMap ? (
            <ToggleGroup
              aria-label={gt`Show workstations as`}
              value={[environmentsView]}
              onValueChange={(next) => {
                const value = next[0];
                if (value === "map" || value === "list") setPickedEnvironmentsView(value);
              }}
            >
              <Toggle value="map">
                {gt({ context: "view switch: show machines as a diagram" })`Map`}
              </Toggle>
              <Toggle value="list">
                {gt({ context: "view switch: show items as a list" })`List`}
              </Toggle>
            </ToggleGroup>
          ) : null
        }
        headerAction={
          <div className="flex items-center gap-1">
            {/* Actions on several machines at once, such as linking several, go here. */}
            <AddEnvironmentDialog
              key={addPrefill?.environmentId ?? "any"}
              {...(canLinkFromPrimary &&
              primaryEnvironmentId &&
              primaryServerConfig?.environment.capabilities.peerLinks
                ? {
                    onLink: (target: EnvironmentId, address: string) =>
                      linkPairedWorkstation(primaryEnvironmentId, target, address),
                  }
                : {})}
              open={addBackendDialogOpen || addPrefill !== null}
              prefill={addPrefill}
              routeTarget={routeTarget}
              error={savedBackendError}
              onOpenChange={handleAddBackendDialogOpenChange}
              onErrorChange={setSavedBackendError}
            />
          </div>
        }
      >
        {environmentsView === "map" ? (
          <EnvironmentsMap
            footerId={searchableSetting("linked-environments").id}
            onAddEnvironment={openAddEnvironment}
            renderSavedEnvironment={(environment) =>
              savedEnvironments.some(
                (listed) => listed.environmentId === environment.environmentId,
              ) ? (
                <SavedBackendListRow
                  key={environment.environmentId}
                  environment={environment}
                  initialRoutesOpen
                  removingEnvironmentId={removingSavedEnvironmentId}
                  onSetEnabled={handleSetSavedBackendEnabled}
                  onSetPinned={handleSetEnvironmentPinned}
                  onRemove={handleRemoveSavedBackend}
                  onAddRoute={openAddRoute}
                />
              ) : null
            }
          />
        ) : (
          <>
            {savedEnvironments.map((environment, index) => {
              const showPinnedHeading = hasPinnedListedEnvironments && index === 0;
              const showOtherHeading =
                hasPinnedListedEnvironments &&
                isPinnedSectionBoundary(savedEnvironments, index, (candidate) => candidate.pinned);
              return (
                <Fragment key={environment.environmentId}>
                  {showPinnedHeading ? (
                    <div className="bg-muted/20 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:px-4">
                      <T context="section heading for pinned environments">Pinned</T>
                    </div>
                  ) : null}
                  {showOtherHeading ? (
                    <div className="bg-muted/20 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:px-4">
                      <T context="section heading for unpinned environments">Other workstations</T>
                    </div>
                  ) : null}
                  <SavedBackendListRow
                    environment={environment}
                    removingEnvironmentId={removingSavedEnvironmentId}
                    onSetEnabled={handleSetSavedBackendEnabled}
                    onSetPinned={handleSetEnvironmentPinned}
                    onRemove={handleRemoveSavedBackend}
                    onAddRoute={openAddRoute}
                  />
                </Fragment>
              );
            })}
            {savedEnvironments.length === 0 ? <EmptyRemoteEnvironments /> : null}
          </>
        )}
      </SettingsSection>
      {clientsSection}
      <WorkstationLinkSettings />
      {environmentsView === "list"
        ? peerLinkHosts.map((environment, index) => (
            <LinkedEnvironmentsSettings
              key={environment.environmentId}
              environmentId={environment.environmentId}
              environmentLabel={peerLinkHosts.length > 1 ? environment.label : null}
              isSearchTarget={index === 0}
            />
          ))
        : null}
    </SettingsPageContainer>
  );
}
