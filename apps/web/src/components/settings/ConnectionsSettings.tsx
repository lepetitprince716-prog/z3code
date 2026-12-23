import { errorDisplayMessage, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m as resolveMessage } from "~/i18n/messages";

import { SessionPermissions } from "./SessionPermissions";
import { Link, useSearch } from "@tanstack/react-router";
import { EllipsisIcon, PencilIcon, PinIcon, PinOffIcon } from "lucide-react";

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
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsFold } from "./SettingsFold";
import { WorkstationAwayRow } from "./SettingsOfflineNotice";
import { EnvironmentMenu, SettingsScopeRow } from "./SettingsScopeMenus";
import { useSearchableSetting } from "./settingsSearch";
import { EnvironmentIconMenu } from "./EnvironmentIconPicker";
import { RenameEnvironmentDialog } from "./RenameEnvironmentDialog";
import { EnvironmentsMap } from "./EnvironmentsMap";
import { LinkedEnvironmentsSettings, WorkstationLinkSettings } from "./LinkedEnvironmentsSettings";
import type { AddEnvironmentError, AddEnvironmentPrefill } from "./AddEnvironmentDialog";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { linkPairedWorkstation, usePeerLinkHosts } from "~/state/peerLinks";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { stackedThreadToast, toastManager } from "../ui/toast";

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
  useEnvironmentScopeDenied,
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
  sortDesktopClientSessions,
  toDesktopPairingLinkRecord,
  toDesktopClientSessionRecord,
  isServerNetworkAccessible,
} from "./ConnectionsSettings.logic";
import {
  AuthorizedClientsHeaderAction,
  PairingClientsList,
  RevokeOtherClientsButton,
} from "./AuthorizedClientsSettings";
import {
  EmptyRemoteEnvironments,
  LocalEnvironmentMcpUrlRow,
  SavedBackendListRow,
} from "./SavedEnvironmentRows";
import { AddEnvironmentDialog } from "./AddEnvironmentDialog";
import { focusAfterRemoving, focusSettingsItem } from "./settingsItemFocus";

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
      <SettingsScopeRow menus={1}>
        <EnvironmentMenu
          ariaLabel={gt`Workstation`}
          value={accessEnvironmentId}
          missingLabel={gt`Unavailable workstation`}
          environments={candidates}
          onChange={(id) => setSelectedEnvironmentId(EnvironmentId.make(id))}
        />
      </SettingsScopeRow>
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
  const [savedBackendError, setSavedBackendError] = useState<AddEnvironmentError | null>(null);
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
  const accessDenied = useEnvironmentScopeDenied(accessEnvironmentId, AuthAccessReadScope);
  const canMaintain = useEnvironmentScope(accessEnvironmentId, AuthEnvironmentMaintainScope);
  const canManageLocalBackend = isPrimaryAccess && canMaintain;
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
          : gt`Couldn't revoke the link.`;
      setDesktopAccessManagementMutationError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't revoke pairing link`,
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
          : gt`Couldn't revoke access.`;
      setDesktopAccessManagementMutationError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't revoke the device's access`,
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
      // The button goes away with the last other device.
      focusSettingsItem(undefined);
      toastManager.add({
        type: "success",
        title:
          result.value === 1
            ? gt`Revoked 1 other device`
            : gt`${plural(
                { count: result.value },
                {
                  other: part`Revoked ${{ count: result.value }} devices`,
                },
              )}`,
        description: gt`Other paired devices will need a new pairing link before reconnecting.`,
      });
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message =
        error instanceof Error
          ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
          : gt`Couldn't revoke the other devices.`;
      setDesktopAccessManagementMutationError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't revoke the other devices`,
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
            ? gt`Couldn't switch the workstation on.`
            : gt`Couldn't switch the workstation off.`;
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: enabled
            ? gt`Couldn't switch the workstation on`
            : gt`Couldn't switch the workstation off`,
          description: message,
        }),
      );
    }
  };

  const removeSavedBackend = async (environment: EnvironmentPresentation) => {
    const environmentId = environment.environmentId;
    setRemovingSavedEnvironmentId(environmentId);
    setSavedBackendError(null);
    const moveFocus = focusAfterRemoving(environmentId);
    // The row disappears as soon as the catalog changes. A reload then needs the new policy.
    await directory.remove(routeOrigins(connectionRoutes(environment.entry)));
    const result = await removeEnvironment(environmentId);
    setRemovingSavedEnvironmentId(null);
    if (result._tag === "Success") moveFocus();
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      const message =
        error instanceof Error
          ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
          : gt`Couldn't remove the workstation.`;
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't remove the workstation`,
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
        : gt`Remove ${{ environment: environment.label }} and its cached threads from this device? It is offline, so you'll need to revoke this device's sign-in on that workstation.`,
      {
        variant: "destructive",
        confirmLabel: gt({ context: "verb, removes a workstation" })`Remove`,
      },
    );
    if (!confirmed) return;
    if (connected) {
      const ended = await endSession({ environmentId: environment.environmentId, input: null });
      if (ended._tag === "Failure") {
        if (isAtomCommandInterrupted(ended)) return;
        const forget = await requestConfirmDialog(
          gt`Couldn't confirm that the sign-in ended on ${{ environment: environment.label }}. Remove it here anyway? You can revoke it on that workstation.`,
          {
            variant: "destructive",
            confirmLabel: gt({ context: "verb, removes a workstation" })`Remove`,
          },
        );
        if (!forget) return;
      }
    }
    await removeSavedBackend(environment);
  };

  const networkDescription = isServerNetworkAccessible(currentAuthPolicy) ? (
    gt`Other devices can connect to this workstation.`
  ) : currentAuthPolicy === "loopback-browser" ? (
    <T>
      Only this workstation can connect. To let other devices in, start z3code with{" "}
      <code>--lan</code>.
    </T>
  ) : (
    gt`Not known.`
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
  if (view === "access") {
    return (
      <SettingsPageContainer scope={accessEnvironmentPicker}>
        {renameDialog}
        {accessEnvironmentId === null ? (
          <SettingsSection {...searchableSetting("connections-environment")} hideTitle>
            <SettingsEmpty
              title={gt`No workstation connected`}
              description={gt`Connect one to see who can reach it.`}
            />
          </SettingsSection>
        ) : (
          <>
            {accessEnvironment && accessEnvironment.connection.phase !== "connected" ? (
              <SettingsSection id="authorized-clients" title={gt`Authorized devices`}>
                <WorkstationAwayRow environment={accessEnvironment} />
              </SettingsSection>
            ) : canReadAccess || canWriteAccess ? (
              <SettingsSection
                id="authorized-clients"
                title={gt`Authorized devices`}
                headerAction={
                  canWriteAccess ? (
                    <AuthorizedClientsHeaderAction
                      environmentId={accessEnvironmentId}
                      delegatableScopes={currentSessionScopes ?? []}
                      onPairingLinkCreated={handlePairingLinkCreated}
                    />
                  ) : undefined
                }
              >
                {canReadAccess ? (
                  <>
                    {desktopAccessManagementError ? (
                      <p role="alert" className="px-3 py-2 text-xs text-destructive">
                        {desktopAccessManagementError}
                      </p>
                    ) : null}
                    <PairingClientsList
                      servedByEnvironment={isPrimaryAccess}
                      isLoading={authAccessChanges.data === null}
                      pairingLinks={desktopPairingLinks}
                      createdPairingCredentials={createdPairingCredentials}
                      sharedPairingLinkId={newestPairingLinkId}
                      clientSessions={desktopClientSessions}
                      revokingPairingLinkId={revokingDesktopPairingLinkId}
                      revokingClientSessionId={revokingDesktopClientSessionId}
                      onRevokePairingLink={handleRevokeDesktopPairingLink}
                      onRevokeClientSession={handleRevokeDesktopClientSession}
                      canRevoke={canWriteAccess}
                    />
                  </>
                ) : (
                  <SettingsEmpty
                    title={gt`This browser can create links but not see who is connected.`}
                  />
                )}
                {canWriteAccess ? (
                  <RevokeOtherClientsButton
                    clientSessions={
                      canReadAccess &&
                      authAccessChanges.error === null &&
                      authAccessChanges.data?.type === "snapshot"
                        ? desktopClientSessions
                        : null
                    }
                    isRevoking={isRevokingOtherDesktopClients}
                    onRevoke={() => void handleRevokeOtherDesktopClients()}
                  />
                ) : null}
              </SettingsSection>
            ) : accessDenied ? (
              <SettingsSection id="authorized-clients" title={gt`Authorized devices`}>
                <SettingsEmpty
                  title={gt`This connection cannot see or manage devices.`}
                  description={gt`Pair this device again with permission to view who has access.`}
                />
              </SettingsSection>
            ) : null}
            <SettingsSection
              {...searchableSetting("connections-environment")}
              title={accessEnvironment?.label ?? gt`This workstation`}
              icon={
                <EnvironmentMachineIcon
                  aria-hidden
                  kind={
                    accessServerConfig
                      ? resolveEnvironmentMachineKind(accessServerConfig)
                      : "desktop"
                  }
                  className="size-4 text-muted-foreground"
                />
              }
              headerAction={
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost-muted"
                        size="icon-sm"
                        aria-label={gt`More actions for this workstation`}
                      />
                    }
                  >
                    <EllipsisIcon />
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
              }
            >
              {canManageLocalBackend ? (
                <SettingsRow
                  title={searchableSetting("network-access").title}
                  description={networkDescription}
                  status={
                    primaryEnvironment?.displayUrl ? (
                      <code className="wrap-anywhere select-text">
                        {primaryEnvironment.displayUrl}
                      </code>
                    ) : null
                  }
                />
              ) : null}
              {isPrimaryAccess && accessEnvironment ? (
                <LocalEnvironmentMcpUrlRow entry={accessEnvironment.entry} />
              ) : null}
              {accessEnvironment ? (
                <SettingsFold title={gt`Permissions`}>
                  <div className="px-3 pb-3">
                    <SessionPermissions
                      environmentId={accessEnvironment.environmentId}
                      connected={accessEnvironment.connection.phase === "connected"}
                    />
                  </div>
                </SettingsFold>
              ) : null}
            </SettingsSection>
          </>
        )}
      </SettingsPageContainer>
    );
  }

  const addEnvironment = (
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
  );

  return (
    <SettingsPageContainer
      actions={
        <>
          {roomForMap && savedEnvironments.length > 0 ? (
            <ToggleGroup
              aria-label={gt`Show workstations as`}
              value={[environmentsView]}
              onValueChange={(next) => {
                const value = next[0];
                if (value === "map" || value === "list") setPickedEnvironmentsView(value);
              }}
            >
              <Toggle value="list">
                {gt({ context: "view switch: show items as a list" })`List`}
              </Toggle>
              <Toggle value="map">
                {gt({ context: "view switch: show machines as a diagram" })`Map`}
              </Toggle>
            </ToggleGroup>
          ) : null}
          {addEnvironment}
        </>
      }
    >
      <SettingsSection {...searchableSetting("remote-environments")} hideTitle>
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
                  initiallyOpen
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
                    <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground">
                      <T context="section heading for pinned environments">Pinned</T>
                    </div>
                  ) : null}
                  {showOtherHeading ? (
                    <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground">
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
      <SettingsSection title={gt`Other devices`} hideTitle>
        <SettingsRow
          title={gt`Let another device use this workstation`}
          control={
            <Button size="sm" variant="outline" render={<Link to="/settings/access" />}>
              <T>Open Sharing & access</T>
            </Button>
          }
        />
      </SettingsSection>
      <WorkstationLinkSettings />
      {environmentsView === "list"
        ? peerLinkHosts.map((environment, index) => (
            <LinkedEnvironmentsSettings
              key={environment.environmentId}
              environmentId={environment.environmentId}
              environmentLabel={
                peerLinkHosts.length > 1
                  ? settingsScopeEnvironmentLabel(environment, environments)
                  : null
              }
              isSearchTarget={index === 0}
            />
          ))
        : null}
    </SettingsPageContainer>
  );
}
