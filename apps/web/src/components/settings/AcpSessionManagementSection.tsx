import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  AcpRegistryOperationError,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
} from "@t3tools/contracts";
import { useEnvironmentScope, readEnvironmentScope } from "~/state/session";
import type {
  AcpRegistrySession,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ServerProvider,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import * as Schema from "effect/Schema";
import { useLayoutEffect, useRef, useState } from "react";
import { msg, useGT, useMessages } from "gt-react";
import { m } from "../../i18n/messages";

import { ensureLocalApi } from "../../localApi";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { toastManager } from "../ui/toast";
import type { Project } from "../../types";
import { projectDisplayName } from "./ProjectSettingsPanel.logic";
import { SettingsRow } from "./settingsLayout";

export type AcpSessionProject = Pick<Project, "id" | "title" | "workspaceRoot"> &
  Partial<Pick<Project, "isScratch" | "hasCustomTitle">>;

const isAcpRegistryOperationError = Schema.is(AcpRegistryOperationError);

type SessionOwnership = Pick<AcpRegistrySession, "importedThreadId" | "nativeHistoryPending">;

function needsImport(session: AcpRegistrySession) {
  return session.importedThreadId === null || session.nativeHistoryPending === true;
}

function reportFailure(title: string, result: AtomCommandResult<unknown, unknown>) {
  if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
  const error = squashAtomCommandFailure(result);
  toastManager.add({
    type: "error",
    title,
    description:
      error instanceof Error
        ? (thrownErrorMessage(error, m) ?? error.message)
        : m(msg("The ACP operation failed.")),
  });
}

interface AcpSessionManagementProps {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly provider: ServerProvider;
  readonly projects: ReadonlyArray<AcpSessionProject>;
  readonly readOnly: boolean;
}

export function AcpSessionManagementSection(props: AcpSessionManagementProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<ProjectId | null>(null);
  const projectId =
    props.projects.find((project) => project.id === selectedProjectId)?.id ??
    props.projects[0]?.id ??
    null;
  if (selectedProjectId !== projectId) setSelectedProjectId(projectId);

  return (
    <InstanceSessionManagement
      key={JSON.stringify([props.environmentId, props.instanceId])}
      {...props}
      projectId={projectId}
      onProjectChange={setSelectedProjectId}
    />
  );
}

function InstanceSessionManagement(
  props: AcpSessionManagementProps & {
    readonly projectId: ProjectId | null;
    readonly onProjectChange: (projectId: ProjectId) => void;
  },
) {
  const gt = useGT();
  const canOperate = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const canRead = useEnvironmentScope(props.environmentId, AuthOrchestrationReadScope);
  const messages = useMessages();
  const { projectId } = props;
  const selectedProject = props.projects.find((project) => project.id === projectId);
  const projectGeneration = useRef(0);
  const deletionsDuringList = useRef<Set<string> | null>(null);
  const ownershipDuringList = useRef<Map<string, SessionOwnership> | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Late continuations must not act on a replaced project scope.
  useLayoutEffect(() => {
    return () => {
      projectGeneration.current += 1;
      deletionsDuringList.current = null;
      ownershipDuringList.current = null;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Retiring a project invalidates its pending operations even when the instance stays mounted.
  }, [projectId]);
  const [sessions, setSessions] = useState<ReadonlyArray<AcpRegistrySession>>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [importingSessionId, setImportingSessionId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [previousProjectId, setPreviousProjectId] = useState(projectId);
  if (previousProjectId !== projectId) {
    setPreviousProjectId(projectId);
    setSessions([]);
    setNextCursor(null);
    setLoading(false);
    setImportingSessionId(null);
    setDeletingSessionId(null);
  }
  const listSessions = useAtomCommand(serverEnvironment.listAcpRegistrySessions, {
    reportFailure: false,
  });
  const importSession = useAtomCommand(serverEnvironment.importAcpRegistrySession, {
    reportFailure: false,
  });
  const deleteSession = useAtomCommand(serverEnvironment.deleteAcpRegistrySession, {
    reportFailure: false,
  });
  const canImport =
    props.provider.nativeSessions?.canLoad === true ||
    props.provider.nativeSessions?.canResume === true;
  const canDelete = props.provider.nativeSessions?.canDelete === true;
  const projectOperationPending =
    loading || importingSessionId !== null || deletingSessionId !== null;

  const loadSessions = async (cursor?: string) => {
    const generation = projectGeneration.current;
    if (projectId === null || loading) return;
    const deletedSessionIds = new Set<string>();
    deletionsDuringList.current = deletedSessionIds;
    const ownershipUpdates = new Map<string, SessionOwnership>();
    ownershipDuringList.current = ownershipUpdates;
    setLoading(true);
    const result = await listSessions({
      environmentId: props.environmentId,
      input: {
        instanceId: props.instanceId,
        projectId,
        ...(cursor === undefined ? {} : { cursor }),
      },
    });
    if (generation !== projectGeneration.current) return;
    deletionsDuringList.current = null;
    ownershipDuringList.current = null;
    setLoading(false);
    if (result._tag === "Success") {
      // A pending list can return a snapshot taken before a deletion or import completed.
      const listedSessions = result.value.sessions
        .filter((session) => !deletedSessionIds.has(session.sessionId))
        .map((session) => {
          const ownership = ownershipUpdates.get(session.sessionId);
          return ownership === undefined ? session : { ...session, ...ownership };
        });
      setSessions((current) =>
        cursor === undefined ? listedSessions : [...current, ...listedSessions],
      );
      setNextCursor(result.value.nextCursor ?? result.value.longNextCursor ?? null);
      return;
    }
    reportFailure(gt`Couldn't list ACP sessions`, result);
  };

  const recordOwnership = (sessionId: string, ownership: SessionOwnership) => {
    ownershipDuringList.current?.set(sessionId, ownership);
    setSessions((current) =>
      current.map((candidate) =>
        candidate.sessionId === sessionId ? { ...candidate, ...ownership } : candidate,
      ),
    );
  };

  const importNativeSession = async (session: AcpRegistrySession) => {
    const generation = projectGeneration.current;
    if (
      !readEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope) ||
      projectId === null ||
      importingSessionId !== null
    )
      return;
    setImportingSessionId(session.sessionId);
    const result = await importSession({
      environmentId: props.environmentId,
      input: {
        instanceId: props.instanceId,
        projectId,
        sessionId: session.sessionId,
        title: session.title,
        updatedAt: session.updatedAt,
      },
    });
    if (generation !== projectGeneration.current) return;
    setImportingSessionId(null);
    if (result._tag === "Success") {
      recordOwnership(session.sessionId, {
        importedThreadId: result.value.threadId,
        nativeHistoryPending: false,
      });
      toastManager.add({
        type: "success",
        title: result.value.imported ? gt`ACP session imported` : gt`ACP session already imported`,
      });
      return;
    }
    const error = result._tag === "Failure" ? squashAtomCommandFailure(result) : undefined;
    const threadId = isAcpRegistryOperationError(error) ? error.threadId : undefined;
    if (threadId !== undefined) {
      // The thread now owns the native session; only its history copy needs a retry.
      recordOwnership(session.sessionId, {
        importedThreadId: threadId,
        nativeHistoryPending: true,
      });
    }
    reportFailure(gt`Couldn't import ACP session`, result);
  };

  const deleteNativeSession = async (session: AcpRegistrySession) => {
    const generation = projectGeneration.current;
    if (projectId === null || deletingSessionId !== null || session.importedThreadId !== null)
      return;
    const confirmed = await ensureLocalApi().dialogs.confirm(
      gt`Permanently delete ACP session "${{ session: session.title ?? session.sessionId }}"?`,
      { variant: "destructive", confirmLabel: gt({ context: "verb, deletes a session" })`Delete` },
    );
    if (
      generation !== projectGeneration.current ||
      !confirmed ||
      !readEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope)
    )
      return;
    setDeletingSessionId(session.sessionId);
    const result = await deleteSession({
      environmentId: props.environmentId,
      input: { instanceId: props.instanceId, projectId, sessionId: session.sessionId },
    });
    if (generation !== projectGeneration.current) return;
    setDeletingSessionId(null);
    if (result._tag === "Success") {
      deletionsDuringList.current?.add(session.sessionId);
      setSessions((current) =>
        current.filter((candidate) => candidate.sessionId !== session.sessionId),
      );
      return;
    }
    reportFailure(gt`Couldn't delete ACP session`, result);
  };

  return (
    <>
      <SettingsRow
        title={gt`Conversations in this agent`}
        description={gt`Import one to go on with it as a z3code thread.`}
        status={props.projects.length === 0 ? gt`Add a project first.` : undefined}
        wide
        control={
          <div className="flex flex-wrap items-center gap-2">
            {props.projects.length > 0 ? (
              <>
                <Select
                  value={projectId ?? ""}
                  disabled={!canRead || projectOperationPending}
                  onValueChange={(value) => {
                    if (value === null) return;
                    props.onProjectChange(value as ProjectId);
                  }}
                >
                  <SelectTrigger
                    aria-label={gt`Project for ACP sessions`}
                    className="w-40 sm:w-48"
                    size="sm"
                  >
                    <SelectValue>
                      {selectedProject && projectDisplayName(selectedProject, messages)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {props.projects.map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        {projectDisplayName(project, messages)}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canRead || loading || projectId === null}
                  onClick={() => void loadSessions()}
                >
                  {loading ? gt`Loading` : sessions.length === 0 ? gt`List sessions` : gt`Refresh`}
                </Button>
              </>
            ) : null}
          </div>
        }
      >
        {sessions.length > 0 || nextCursor !== null ? (
          <>
            {sessions.length > 0 ? (
              <div className="mt-2">
                {sessions.map((session) => (
                  <div
                    key={session.sessionId}
                    className="flex min-h-11 min-w-0 items-center justify-between gap-3 py-1"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm text-foreground">
                        {session.title ?? session.sessionId}
                      </p>
                      <code className="block truncate text-xs text-muted-foreground">
                        {session.sessionId}
                      </code>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost-muted"
                        disabled={
                          !canOperate ||
                          !canImport ||
                          !needsImport(session) ||
                          importingSessionId !== null
                        }
                        onClick={() => void importNativeSession(session)}
                      >
                        {!needsImport(session)
                          ? gt`Imported`
                          : importingSessionId === session.sessionId
                            ? gt`Importing`
                            : gt({ context: "verb" })`Import`}
                      </Button>
                      {canDelete ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost-muted"
                          disabled={
                            !canOperate ||
                            session.importedThreadId !== null ||
                            deletingSessionId !== null
                          }
                          onClick={() => void deleteNativeSession(session)}
                        >
                          {deletingSessionId === session.sessionId
                            ? gt`Deleting`
                            : gt({ context: "verb, deletes a session" })`Delete`}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {nextCursor !== null ? (
              <Button
                type="button"
                size="sm"
                variant="ghost-muted"
                className="w-fit"
                disabled={!canRead || loading}
                onClick={() => void loadSessions(nextCursor)}
              >
                {loading ? gt`Loading` : gt`Load more`}
              </Button>
            ) : null}
          </>
        ) : null}
      </SettingsRow>
    </>
  );
}
