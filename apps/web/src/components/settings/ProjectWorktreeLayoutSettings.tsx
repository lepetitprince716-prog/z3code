import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthTerminalOperateScope,
  type WorktreeLayoutCommand,
  type WorktreeLayoutCommandKind,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import type { SidebarProjectGroupMember } from "../../sidebarProjectGrouping";
import { useEnvironments } from "../../state/environments";
import { filesystemEnvironment, useFilesystemReadAccess } from "../../state/filesystem";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { WORKTREE_LAYOUT_COMMAND_LABELS } from "../WorktreeLayoutApprovalDialogHost";
import { SettingsRow, SettingsSection } from "./settingsLayout";

const COMMAND_TITLES: Record<WorktreeLayoutCommandKind, string> = {
  create: msg("Create command"),
  remove: msg("Remove command"),
};

/** The `worktreeLayout` commands each checkout's `z3code.json` declares, and whether they may run. */
export function ProjectWorktreeLayoutSettings({
  members,
}: {
  members: ReadonlyArray<SidebarProjectGroupMember>;
}) {
  const checkouts = members.filter((member) => !member.isScratch);
  return checkouts.map((member) => (
    <CheckoutWorktreeLayout
      key={member.physicalProjectKey}
      member={member}
      showCheckout={checkouts.length > 1}
    />
  ));
}

function CheckoutWorktreeLayout({
  member,
  showCheckout,
}: {
  member: SidebarProjectGroupMember;
  showCheckout: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const environmentId = member.environmentId;
  const { environments } = useEnvironments();
  const isConnected =
    environments.find((entry) => entry.environmentId === environmentId)?.connection.phase ===
    "connected";
  const access = useFilesystemReadAccess(environmentId);
  const canApprove = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const query = useEnvironmentQuery(
    access.canReadFiles
      ? filesystemEnvironment.layoutCommands({ environmentId, input: { projectId: member.id } })
      : null,
  );
  const approve = useAtomCommand(filesystemEnvironment.approveLayoutCommands, {
    reportFailure: false,
  });
  const [savingKind, setSavingKind] = useState<WorktreeLayoutCommandKind | null>(null);
  const commands = query.data?.commands ?? [];
  // A failed first read is not a project without commands.
  if (query.data === null && query.error !== null) {
    return (
      <SettingsSection id="project-worktree-layout" title={gt`Worktree commands`}>
        <SettingsRow
          title={gt`Couldn't load the worktree commands`}
          description={query.error}
          control={
            <Button size="sm" variant="outline" onClick={query.refresh}>
              <T>Retry</T>
            </Button>
          }
        />
      </SettingsSection>
    );
  }
  // Most projects declare none, and then there is nothing to show.
  if (commands.length === 0) return null;

  // Approving sends the text on screen, so a file that changed since is not approved unseen.
  const save = async (command: WorktreeLayoutCommand, approved: boolean) => {
    setSavingKind(command.kind);
    const result = await approve({
      environmentId,
      input: {
        projectId: member.id,
        approvals: [{ kind: command.kind, command: approved ? command.command : null }],
      },
    });
    setSavingKind(null);
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: approved ? gt`Couldn't approve the command` : gt`Couldn't revoke the approval`,
        description: thrownErrorMessage(error, m) ?? undefined,
      });
    }
    query.refresh();
  };

  return (
    <SettingsSection
      id="project-worktree-layout"
      title={gt`Worktree commands`}
      description={
        <>
          <T>
            Commands from this project's <code>z3code.json</code> that set up worktree threads. They
            run on this workstation with your permissions, and need approval again when their text
            changes.
          </T>
          {showCheckout ? (
            <span className="mt-1 block truncate">
              {member.environmentLabel ?? gt`Workstation`} · {member.workspaceRoot}
            </span>
          ) : null}
        </>
      }
    >
      {commands.map((command) => (
        <SettingsRow
          key={command.kind}
          title={m(COMMAND_TITLES[command.kind])}
          description={m(WORKTREE_LAYOUT_COMMAND_LABELS[command.kind])}
          status={
            command.approved ? (
              <T>Approved</T>
            ) : (
              <span className="text-warning-foreground">
                <T>Needs approval</T>
              </span>
            )
          }
          control={
            <Button
              size="sm"
              variant={command.approved ? "ghost" : "outline"}
              disabled={!canApprove || !isConnected || savingKind !== null || query.isPending}
              aria-label={
                command.approved
                  ? gt`Revoke approval of the ${{ kind: command.kind }} command`
                  : gt`Approve the ${{ kind: command.kind }} command`
              }
              onClick={() => void save(command, !command.approved)}
            >
              {command.approved ? <T>Revoke</T> : <T>Approve</T>}
            </Button>
          }
        >
          <pre className="my-2 max-h-48 overflow-auto rounded-md bg-background px-3 py-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap">
            {command.command}
          </pre>
        </SettingsRow>
      ))}
      {!canApprove ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          <T>This connection cannot approve commands. Use a client that can use the terminal.</T>
        </p>
      ) : null}
      {query.error ? (
        <p role="alert" className="px-3 py-2 text-xs text-warning-foreground">
          {query.error}
        </p>
      ) : null}
    </SettingsSection>
  );
}
