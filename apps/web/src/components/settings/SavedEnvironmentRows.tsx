import { SessionPermissions } from "./SessionPermissions";
import { CopyIcon, EllipsisIcon, PencilIcon, PinIcon, PinOffIcon, Trash2Icon } from "lucide-react";

import { useState } from "react";
import { type EnvironmentId, resolveEnvironmentMachineKind } from "@t3tools/contracts";
import {
  hasSavedBearerRoute,
  connectionErrorText,
  connectionStatusText,
  environmentMcpUrl,
  localEnvironmentMcpUrl,
  type ConnectionCatalogEntry,
} from "@t3tools/client-runtime/connection";

import { msg, T, useGT, useMessages } from "gt-react";
import { m, type MessageResolver } from "../../i18n/messages";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { EnvironmentIconMenu } from "./EnvironmentIconPicker";
import { EnvironmentRoutesList } from "./EnvironmentRoutesList";
import { RenameEnvironmentDialog } from "./RenameEnvironmentDialog";
import {
  ConnectionDiagnosisPanel,
  ConnectionDiagnosisSummary,
  useConnectionDiagnosis,
} from "./ConnectionDiagnosisDetails";
import { usePreparedConnection } from "~/state/session";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { environmentTransportLabel } from "./environmentTransport";
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsFoldedText } from "./SettingsFold";
import { SettingsListRow } from "./SettingsListRow";
import { settingsItemProps } from "./settingsItemFocus";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Button } from "../ui/button";
import { resolveServerConfigVersionMismatch } from "~/versionSkew";
import { environmentCatalog } from "~/connection/catalog";
import { isLoopbackHostname } from "~/environments/primary/target";

import type { EnvironmentPresentation } from "~/state/environments";

import { useAtomCommand } from "../../state/use-atom-command";

type SavedBackendListRowProps = {
  environment: EnvironmentPresentation;
  removingEnvironmentId: EnvironmentId | null;
  onSetEnabled: (environmentId: EnvironmentId, enabled: boolean) => void;
  onSetPinned: (environmentId: EnvironmentId, pinned: boolean) => void;
  onRemove: (environment: EnvironmentPresentation) => void;
  onAddRoute: (environment: EnvironmentPresentation) => void;
  /** The map shows one machine at a time, unfolded; the list keeps them folded. */
  initiallyOpen?: boolean;
};

export function savedBackendStatus(
  environment: EnvironmentPresentation,
  resolve: MessageResolver = m,
): {
  readonly text: string;
  readonly tone: "muted" | "error";
} {
  if (!environment.entry.enabled && environment.connection.phase !== "unsupported")
    return { text: resolve(msg({ context: "environment switched off" })`Off`), tone: "muted" };
  const { connection } = environment;
  const error = connectionErrorText(connection, resolve);
  switch (connection.phase) {
    case "connected":
      return { text: resolve(msg("Connected")), tone: "muted" };
    case "connecting":
      return { text: resolve(msg("Connecting")), tone: "muted" };
    case "reconnecting":
      return {
        text: error ? resolve(msg`Reconnecting: ${{ error }}`) : resolve(msg("Reconnecting")),
        tone: "error",
      };
    case "unsupported":
      return { text: resolve(msg("Client not supported")), tone: "muted" };
    case "error":
      return {
        text: error
          ? resolve(msg`Connection failed: ${{ error }}`)
          : resolve(msg("Connection failed")),
        tone: "error",
      };
    case "offline":
      return { text: resolve(msg("Offline")), tone: "muted" };
    case "available":
      return { text: resolve(msg("Not connected")), tone: "muted" };
  }
}

function useCopyMcpUrl() {
  const gt = useGT();
  return useCopyToClipboard<{ url: string }>({
    target: {
      target: "MCP URL",
      failureMessage: msg("Couldn't copy MCP URL to the clipboard."),
    },
    onCopy: ({ url }) => {
      toastManager.add({
        type: "success",
        title: gt`MCP URL copied`,
        description: gt`Add it to an agent, e.g. claude mcp add --transport http z3code ${{ url }}`,
      });
    },
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't copy MCP URL`,
          description: error.message,
        }),
      );
    },
  });
}

export function SavedBackendListRow({
  environment,
  removingEnvironmentId,
  onSetEnabled,
  onSetPinned,
  onRemove,
  onAddRoute,
  initiallyOpen = false,
}: SavedBackendListRowProps) {
  const messages = useMessages();
  const gt = useGT();
  const [open, setOpen] = useState(initiallyOpen);
  const [renameOpen, setRenameOpen] = useState(false);
  const environmentId = environment.environmentId;
  const unsupported = environment.connection.phase === "unsupported";
  const blocked = unsupported && !hasSavedBearerRoute(environment.entry);
  const enabled = environment.entry.enabled && !unsupported;
  const isConnected = environment.connection.phase === "connected";
  const isRemoving = removingEnvironmentId === environmentId;
  const errorTraceId = environment.connection.traceId;
  const { copyToClipboard: copyTraceIdToClipboard } = useCopyToClipboard<{ traceId: string }>({
    target: {
      target: "trace ID",
      failureMessage: msg("Couldn't copy trace ID to the clipboard."),
    },
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't copy trace ID`,
          description: error.message,
        }),
      );
    },
  });
  const copyTraceId = (traceId: string) => {
    copyTraceIdToClipboard(traceId, { traceId });
  };
  const { copyToClipboard: copyMcpUrl } = useCopyMcpUrl();
  const versionMismatch = resolveServerConfigVersionMismatch(environment.serverConfig, messages);
  const status = savedBackendStatus(environment, messages);
  const serverVersion = environment.serverConfig?.environment.serverVersion ?? null;
  const retryNow = useAtomCommand(environmentCatalog.retryNow);
  const { diagnosis, state: connectionState } = useConnectionDiagnosis(environment);
  const prepared = usePreparedConnection(environmentId);
  const connectedTarget = isConnected && prepared._tag === "Some" ? prepared.value.target : null;
  const mcpUrl = environmentMcpUrl({
    entry: environment.entry,
    connectedTarget,
  });
  const machineKind = resolveEnvironmentMachineKind(environment.serverConfig);
  const subtitleText = [
    // The diagnosis names the failure in full.
    diagnosis ? null : status.text,
    environmentTransportLabel(environment, connectedTarget, messages),
    enabled && versionMismatch ? serverVersion : null,
  ]
    .filter((value): value is string => value !== null)
    .join(" · ");

  return (
    <SettingsListRow
      {...settingsItemProps(environmentId)}
      icon={<EnvironmentMachineIcon aria-hidden kind={machineKind} />}
      title={environment.label}
      dimmed={!enabled}
      expanded={open}
      onOpen={() => setOpen((current) => !current)}
      subtitle={
        // The end of the line says that the connection is not encrypted, so a phone shows all of it.
        <span
          className={cn(
            "max-sm:wrap-anywhere max-sm:whitespace-normal",
            !diagnosis && enabled && status.tone === "error" && "text-destructive",
          )}
        >
          {diagnosis ? (
            <ConnectionDiagnosisSummary
              diagnosis={diagnosis}
              retryAt={connectionState.phase === "backoff" ? connectionState.retryAt : null}
            />
          ) : (
            subtitleText
          )}
        </span>
      }
      detail={
        open ? (
          <div className="grid gap-4">
            {diagnosis ? (
              <ConnectionDiagnosisPanel
                hostLabel={environment.label}
                diagnosis={diagnosis}
                onRetry={() => void retryNow(environmentId)}
              />
            ) : unsupported ? (
              <p className="text-xs text-muted-foreground">
                {connectionErrorText(environment.connection, messages) ??
                  connectionStatusText(environment.connection, messages)}
              </p>
            ) : null}
            {versionMismatch ? (
              <p className="text-xs text-muted-foreground">
                {gt`It runs z3code ${{ serverVersion: versionMismatch.serverVersion }}, this page ${{ clientVersion: versionMismatch.clientVersion }}.`}
              </p>
            ) : null}
            <EnvironmentRoutesList
              environment={environment}
              onAddRoute={() => onAddRoute(environment)}
            />
            <SettingsFoldedText summary={gt`Permissions`}>
              <SessionPermissions
                environmentId={environmentId}
                connected={isConnected}
                routeContext
              />
            </SettingsFoldedText>
          </div>
        ) : null
      }
    >
      <SharedTooltipTrigger
        render={
          <Switch
            checked={enabled}
            disabled={isRemoving || blocked}
            aria-label={
              enabled
                ? gt`Switch off ${{ label: environment.label }}`
                : gt`Switch on ${{ label: environment.label }}`
            }
            onCheckedChange={(checked) => onSetEnabled(environmentId, checked)}
          />
        }
        label={blocked ? gt`Client not supported` : enabled ? gt`Switch off` : gt`Switch on`}
      />
      <Menu>
        <MenuTrigger
          render={
            <Button
              type="button"
              variant="ghost-muted"
              size="icon-sm"
              disabled={isRemoving}
              aria-label={gt`More actions for ${{ label: environment.label }}`}
            />
          }
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem onClick={() => onSetPinned(environmentId, !environment.pinned)}>
            {environment.pinned ? <PinOffIcon /> : <PinIcon />}
            {environment.pinned
              ? gt({ context: "verb, unpin an environment" })`Unpin`
              : gt({ context: "verb, pin an environment" })`Pin`}
          </MenuItem>
          <EnvironmentIconMenu
            environmentId={environmentId}
            serverConfig={environment.serverConfig}
          />
          <MenuItem onClick={() => setRenameOpen(true)}>
            <PencilIcon />
            <T>Rename…</T>
          </MenuItem>
          {mcpUrl ? (
            <MenuItem onClick={() => copyMcpUrl(mcpUrl, { url: mcpUrl })}>
              <CopyIcon />
              <T>Copy MCP URL</T>
            </MenuItem>
          ) : null}
          {errorTraceId ? (
            <MenuItem onClick={() => copyTraceId(errorTraceId)}>
              <CopyIcon />
              <T>Copy trace ID</T>
            </MenuItem>
          ) : null}
          <MenuSeparator />
          <MenuItem variant="destructive" onClick={() => onRemove(environment)}>
            <Trash2Icon />
            {isRemoving ? gt`Removing…` : gt`Remove from this device…`}
          </MenuItem>
        </MenuPopup>
      </Menu>
      <RenameEnvironmentDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        target={{
          environmentId,
          localOnly: true,
          label:
            environment.entry.target._tag === "BearerConnectionTarget"
              ? (environment.entry.target.localName ?? "")
              : "",
          serverConfig: isConnected ? environment.serverConfig : null,
        }}
      />
    </SettingsListRow>
  );
}

/** Copying the host's own MCP address, for hosted agents or agents on this machine. */
export function LocalEnvironmentMcpUrlRow({ entry }: { readonly entry: ConnectionCatalogEntry }) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const { copyToClipboard: copyMcpUrl } = useCopyMcpUrl();
  const mcpUrl = localEnvironmentMcpUrl({ entry });
  if (mcpUrl === null) return null;
  const loopback = isLoopbackHostname(new URL(mcpUrl).hostname);
  return (
    <SettingsRow
      {...setting("mcp-url")}
      description={
        loopback
          ? gt`For agents running on this workstation.`
          : gt`For agents that can reach this workstation.`
      }
      status={<code className="wrap-anywhere select-text">{mcpUrl}</code>}
      control={
        <Button size="sm" variant="outline" onClick={() => copyMcpUrl(mcpUrl, { url: mcpUrl })}>
          <T>Copy</T>
        </Button>
      }
    />
  );
}

export function EmptyRemoteEnvironments() {
  return (
    <SettingsEmpty
      title={<T>No other workstations</T>}
      description={
        <T>
          On the other workstation, open Settings → Sharing & access and create a link. Then add it
          here.
        </T>
      }
    />
  );
}
