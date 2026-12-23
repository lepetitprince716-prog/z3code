import { serverFailureText, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import { threadTitleMatchesQuery } from "@t3tools/client-runtime/state/thread-search";
import { AsyncResult } from "effect/reactivity";
import {
  ChevronDownIcon,
  CopyIcon,
  InboxIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import type {
  EnvironmentId,
  OrchestrationV2ThreadLaunchWorkspaceStrategy,
  ProjectId,
  ScheduledTask,
  ScheduledTaskId,
  ScheduledTaskThreadMode,
  ScheduledTaskUpsertInput,
  ScheduledTaskWebhookDeliverySummary,
  ThreadId,
} from "@t3tools/contracts";
import {
  defaultWebhookPrompt,
  emptyWebhookFilterDraft,
  parseWebhookFilterDrafts,
  removeWebhookFilterDraft,
  WEBHOOK_FILTER_OPS,
  type WebhookFilterDraft,
} from "@t3tools/client-runtime/scheduled-task-webhook";
import { scheduleTimeZoneLabel } from "@t3tools/client-runtime/scheduled-task-time-zone";
import { scheduledTaskWorktreeBaseRef } from "@t3tools/client-runtime/scheduled-task-worktree";
import {
  MAX_WEBHOOK_FILTERS,
  MIN_SCHEDULED_TASK_INTERVAL_MS,
  ProviderInstanceId,
  resolveEnvironmentMachineKind,
  scheduledTaskThreadMode,
  trimAsciiWhitespace,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { msg, T, useGT, useLocale, useMessages, Var, plural, part } from "gt-react";
import { m } from "../../i18n/messages";

import { useClientSettings, useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { requestConfirmDialog } from "../../confirmDialog";
import { cn } from "../../lib/utils";
import { webhookAddress } from "@t3tools/client-runtime/webhook-address";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { ScheduledRelativeLabel } from "./ScheduledRelativeLabel";
import {
  useEnvironment,
  useEnvironmentHttpBaseUrl,
  type EnvironmentPresentation,
} from "../../state/environments";
import {
  useProjects,
  useQuietThreadShell,
  useThreadShell,
  useVisibleThreadShells,
} from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { usePaginatedBranches, useThreadSearch } from "../../state/queries";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { threadFamilies } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { WorktreeBaseBranchPicker } from "../WorktreeBaseBranchPicker";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import {
  AuthOrchestrationOperateScope,
  ProviderInstanceEnvironmentVariableName,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { resolvePastedPath } from "@t3tools/shared/path";
import { readEnvironmentScope, useEnvironmentScopeDenied } from "~/state/session";
import { projectDisplayName } from "./ProjectSettingsPanel.logic";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsGroup } from "./SettingsGroup";
import { settingsScopeEnvironmentLabel, settingsScopeEnvironmentLabels } from "./settingsScopeAxis";
import {
  WEBHOOK_SIGNATURE_DEFAULTS,
  changeDraftProject,
  moveDraftToThread,
  lastRunFailure,
  scheduleDraftErrors,
  scheduledTaskDestinationThreads,
  toDateTimeLocalValue,
  webhookDeliveryLabel,
  defaultScheduledTaskProjectId,
  matchesScheduledTaskScope,
  scheduleFromDraft,
  scheduleLabel,
  scheduledTaskDefaultModel,
  weekdayShortLabel,
  taskToDraft,
  unbindDraftFromThread,
  type DraftState,
  type ScheduleMode,
  type WorkspaceMode,
} from "./scheduledTasksSettings.logic";
import { Label } from "../ui/label";
import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuSeparator } from "../ui/menu";
import { ToggleGroup, Toggle } from "../ui/toggle-group";
import { Skeleton } from "../ui/skeleton";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { createModelSelection } from "@t3tools/shared/model";
import { Button } from "../ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
} from "../ui/combobox";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { useSearchableSetting } from "./settingsSearch";
import {
  InertControl,
  SettingsPageContainer,
  SettingsSearchTarget,
  SettingsSection,
  SETTINGS_PICKER_TRIGGER,
} from "./settingsLayout";
import { SettingsEmpty } from "./SettingsEmpty";
import { WorkstationAwayRow } from "./SettingsOfflineNotice";
import { SettingsFold, SettingsFoldedText } from "./SettingsFold";
import { SettingsListRow } from "./SettingsListRow";
import {
  focusAfterRemoving,
  focusSettingsItem,
  SETTINGS_ADD_PROPS,
  settingsItemProps,
} from "./settingsItemFocus";

const isSigningKeyName = Schema.is(ProviderInstanceEnvironmentVariableName);
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const WEEKDAY_SHORT = [
  msg({ context: "two-letter Sunday" })`Su`,
  msg({ context: "two-letter Monday" })`Mo`,
  msg({ context: "two-letter Tuesday" })`Tu`,
  msg({ context: "two-letter Wednesday" })`We`,
  msg({ context: "two-letter Thursday" })`Th`,
  msg({ context: "two-letter Friday" })`Fr`,
  msg({ context: "two-letter Saturday" })`Sa`,
] as const;

// Thread ids are trimmed, so the leading space keeps this from matching one.
const NEW_THREAD_DESTINATION = " new-thread";

const WORKSPACE_MODE_LABELS: Record<WorkspaceMode, string> = {
  worktree: msg("Create a new worktree"),
  root: msg("Use the project checkout"),
  existing_worktree: msg("Use a specific checkout"),
};

const EMPTY_DRAFT: DraftState = {
  editingId: null,
  title: "",
  prompt: "",
  enabled: true,
  scheduleMode: "fixed",
  intervalMinutes: "15",
  timeOfDay: "09:00",
  runAt: "",
  savedRunAt: "",
  weekdays: new Set([1, 2, 3, 4, 5]),
  projectId: "",
  threadId: "",
  savedThreadId: "",
  threadMode: "new_thread",
  workspaceMode: "worktree",
  baseRef: "",
  existingWorktreePath: "",
  modelSelection: null,
  runtimeMode: "full-access",
  interactionMode: "default",
  signatureEnabled: false,
  ...WEBHOOK_SIGNATURE_DEFAULTS,
  signatureSecretEnv: "",
  replayKey: "",
  coalesceKey: "",
  coalesceWindowSeconds: "",
  filters: [],
  savedFilters: [],
};

function WebhookFiltersField({
  filters,
  onChange,
}: {
  filters: ReadonlyArray<WebhookFilterDraft>;
  onChange: (filters: ReadonlyArray<WebhookFilterDraft>) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const update = (index: number, patch: Partial<WebhookFilterDraft>) =>
    onChange(filters.map((filter, at) => (at === index ? { ...filter, ...patch } : filter)));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <Label>
            <T>Filters</T>
          </Label>
          <p className="text-sm text-muted-foreground">
            <T>
              Run only when every filter matches. Other requests are logged as filtered. Separate
              “is one of” values with commas; a value can't contain a comma.
            </T>
          </p>
        </div>
        <Button
          className="shrink-0"
          variant="outline"
          size="sm"
          disabled={filters.length >= MAX_WEBHOOK_FILTERS}
          onClick={() => onChange([...filters, emptyWebhookFilterDraft()])}
        >
          <PlusIcon />
          <T>Add filter</T>
        </Button>
      </div>
      {filters.map((filter, index) => (
        // Always stacked: the dialog stays narrow on wide windows, so a single line
        // would cut off typical paths and values. The grid wrappers size each control
        // without restyling it; a grid item stretches to its minmax(0, 1fr) track.
        <div key={filter.id} className="space-y-2 pt-1">
          <div className="flex items-center gap-2">
            <div className="grid min-w-0 flex-1 grid-cols-1">
              <Input
                aria-label={gt`Filter ${{ number: index + 1 }} path`}
                placeholder="body.action"
                value={filter.path}
                onChange={(event) => update(index, { path: event.target.value })}
              />
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={gt`Remove filter ${{ number: index + 1 }}`}
              onClick={() => onChange(removeWebhookFilterDraft(filters, filter.id))}
            >
              <Trash2Icon />
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Select
              value={filter.op}
              onValueChange={(op) => {
                const known = WEBHOOK_FILTER_OPS.find((option) => option.op === op);
                if (known) update(index, { op: known.op });
              }}
            >
              <div className="grid w-44 shrink-0 grid-cols-1">
                <SelectTrigger size="sm" aria-label={gt`Filter ${{ number: index + 1 }} test`}>
                  <SelectValue>
                    {messages(WEBHOOK_FILTER_OPS.find((option) => option.op === filter.op)?.label)}
                  </SelectValue>
                </SelectTrigger>
              </div>
              <SelectPopup>
                {WEBHOOK_FILTER_OPS.map((option) => (
                  <SelectItem key={option.op} value={option.op}>
                    {messages(option.label)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            {filter.op === "exists" ? null : (
              <div className="grid min-w-0 flex-1 grid-cols-1">
                <Input
                  aria-label={gt`Filter ${{ number: index + 1 }} value`}
                  // oxlint-disable-next-line t3code/no-untranslated-copy -- webhook action values, matched literally
                  placeholder={filter.op === "in" ? "opened, reopened" : "opened"}
                  value={filter.value}
                  onChange={(event) => update(index, { value: event.target.value })}
                />
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Field({
  label,
  hint,
  htmlFor,
  error,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  /** Shown under the control. The control itself takes `aria-invalid`. */
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="flex items-baseline justify-between" htmlFor={htmlFor}>
        <span>{label}</span>
        {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
      </Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function deliveryOutcomeTone(outcome: string) {
  return outcome === "dispatch_failed" || outcome === "rejected_signature"
    ? "text-destructive"
    : "text-foreground";
}

export function ScheduledTasksSettings(target: {
  readonly environmentId?: EnvironmentId | undefined;
  readonly taskId?: ScheduledTaskId | undefined;
}) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const { scope, environments, connectedEnvironments, environment } = useSettingsScope();
  const [editor, setEditor] = useState<{
    environmentId: EnvironmentId;
    task: ScheduledTask | null;
  } | null>(null);
  const openForEdit = (environmentId: EnvironmentId, task: ScheduledTask) => {
    setEditor({ environmentId, task });
  };
  const defaultEnvironment = environment ?? connectedEnvironments[0];
  const linkedEnvironmentId = target.environmentId ?? defaultEnvironment?.environmentId;
  const linkedEnvironmentConnected = environments.some(
    (entry) =>
      entry.environmentId === linkedEnvironmentId &&
      entry.connection.phase === "connected" &&
      entry.serverConfig !== null,
  );
  const linkedTasksQuery = useEnvironmentQuery(
    target.taskId !== undefined && linkedEnvironmentId !== undefined && linkedEnvironmentConnected
      ? serverEnvironment.scheduledTasksLive({ environmentId: linkedEnvironmentId, input: {} })
      : null,
  );
  const linkedTask = linkedTasksQuery.data?.tasks.find(
    (task) =>
      task.id === target.taskId &&
      linkedEnvironmentId !== undefined &&
      matchesScheduledTaskScope(scope, linkedEnvironmentId, task.projectId),
  );
  // A `taskId` link opens its editor once, the first time the task loads. The editor then owns
  // the session until close, so a disconnect that disables the query cannot drop unsaved edits.
  // An editor the user already opened wins: a late-loading link must not replace its draft.
  const [openedLinkTaskId, setOpenedLinkTaskId] = useState<ScheduledTaskId | undefined>();
  if (target.taskId === undefined && openedLinkTaskId !== undefined) {
    setOpenedLinkTaskId(undefined);
  }
  if (linkedTask && linkedEnvironmentId !== undefined && openedLinkTaskId !== target.taskId) {
    setOpenedLinkTaskId(target.taskId);
    if (editor === null) setEditor({ environmentId: linkedEnvironmentId, task: linkedTask });
  }
  const navigate = useNavigate({ from: "/settings/scheduled-tasks" });
  const closeEditor = () => {
    setEditor(null);
    if (target.taskId === undefined) return;
    // A link opened the editor, so no control here is waiting to take focus back.
    focusSettingsItem(target.taskId);
    void navigate({
      to: "/settings/scheduled-tasks",
      search: ({ taskId: _closed, ...rest }) => rest,
      replace: true,
    });
  };
  const createPermissions = useAtomValue(
    scheduledTaskCreatePermissionsAtom(
      environmentIdsKey(connectedEnvironments.map((entry) => entry.environmentId)),
    ),
  );
  const permittedEnvironments = connectedEnvironments.filter(
    (_entry, index) => createPermissions[index],
  );
  const creationEnvironment =
    permittedEnvironments.find(
      (entry) => entry.environmentId === defaultEnvironment?.environmentId,
    ) ?? permittedEnvironments[0];
  const createTask = () =>
    creationEnvironment &&
    setEditor({ environmentId: creationEnvironment.environmentId, task: null });
  const newTaskButton = (
    <Button
      size="sm"
      variant="outline"
      aria-label={gt`New task`}
      {...SETTINGS_ADD_PROPS}
      disabled={!creationEnvironment}
      onClick={createTask}
    >
      <PlusIcon />
      <span className="max-sm:sr-only">
        <T>New task</T>
      </span>
    </Button>
  );
  return (
    <SettingsPageContainer actions={newTaskButton}>
      <SettingsSearchTarget {...setting("scheduled-tasks")} className="flex flex-col gap-8">
        {scope.kind === "unavailable" ? (
          <SettingsGroup>
            <SettingsEmpty title={scope.message} />
          </SettingsGroup>
        ) : environments.length === 0 ? (
          <SettingsGroup>
            <SettingsEmpty title={gt`Connect a workstation to schedule tasks on it.`} />
          </SettingsGroup>
        ) : environments.length > 1 ? (
          <ScheduledTaskEnvironmentList
            environmentId={linkedEnvironmentId}
            taskId={target.taskId}
            onEdit={openForEdit}
          />
        ) : (
          environments.map((entry) => (
            <ScheduledTaskEnvironmentSection
              key={entry.environmentId}
              environment={entry}
              taskId={linkedEnvironmentId === entry.environmentId ? target.taskId : undefined}
              onEdit={openForEdit}
            />
          ))
        )}
      </SettingsSearchTarget>
      {editor ? (
        <ScheduledTaskEditorDialog
          key={`${editor.environmentId}:${editor.task?.id ?? "new"}`}
          initialEnvironmentId={editor.environmentId}
          task={editor.task}
          onClose={closeEditor}
        />
      ) : null}
    </SettingsPageContainer>
  );
}

const scheduledTaskCreatePermissionsAtom = environmentAtomList(
  "web-scheduled-task-create-permissions",
  serverEnvironment.upsertScheduledTask.permissionAtom,
);

const scheduledTasksListAtom = environmentAtomList("web-scheduled-tasks-list", (environmentId) =>
  serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
);

function ScheduledTaskEnvironmentList({
  environmentId,
  taskId,
  onEdit,
}: {
  readonly environmentId: EnvironmentId | undefined;
  readonly taskId: ScheduledTaskId | undefined;
  readonly onEdit: (environmentId: EnvironmentId, task: ScheduledTask) => void;
}) {
  const messages = useMessages();
  const gt = useGT();
  const { scope, environments } = useSettingsScope();
  const connectedIds = environments.flatMap((environment) =>
    environment.connection.phase === "connected" && environment.serverConfig !== null
      ? [environment.environmentId]
      : [],
  );
  const queries = useAtomValue(scheduledTasksListAtom(environmentIdsKey(connectedIds)));
  const states = environments.map((environment) => {
    const index = connectedIds.indexOf(environment.environmentId);
    const query = index < 0 ? null : queries[index]!;
    const data = query === null ? null : AsyncResult.getOrElse(query, () => null);
    return {
      environment,
      connected: index >= 0,
      timeZone: data?.timeZone,
      tasks: data?.tasks.filter((task) =>
        matchesScheduledTaskScope(scope, environment.environmentId, task.projectId),
      ),
      hasTasksElsewhere: (data?.tasks.length ?? 0) > 0,
      error: query?._tag === "Failure" ? formatEnvironmentQueryError(query.cause, messages) : null,
    };
  });
  const linkedState = states.find((state) => state.environment.environmentId === environmentId);
  const linkedTask = linkedState?.tasks?.find((task) => task.id === taskId);

  const loaded = states.filter((state) => state.connected && state.error === null && state.tasks);
  const populated = loaded.filter((state) => state.tasks && state.tasks.length > 0);
  const loading = states.some((state) => state.connected && state.error === null && !state.tasks);
  const failed = states.filter((state) => state.connected && state.error !== null);
  const offline = states.filter((state) => !state.connected);
  const namesOffline = offline.length > 0 && offline.length < states.length;
  const names = (list: typeof states) =>
    list
      .map(({ environment }) => settingsScopeEnvironmentLabel(environment, environments))
      .join(", ");

  return (
    <>
      {taskId && linkedState?.tasks && linkedState.error === null && !linkedTask ? (
        <SettingsGroup>
          <LinkedTaskUnavailable />
        </SettingsGroup>
      ) : null}
      {populated.map(({ environment, tasks, timeZone }) => (
        <SettingsSection
          key={environment.environmentId}
          title={settingsScopeEnvironmentLabel(environment, environments)}
          icon={
            <EnvironmentMachineIcon
              aria-hidden
              kind={resolveEnvironmentMachineKind(environment.serverConfig)}
              className="size-4 text-muted-foreground"
            />
          }
        >
          <ReadOnlyTasksNotice environmentId={environment.environmentId} />
          {tasks?.map((task) => (
            <ScheduledTaskRow
              key={task.id}
              environmentId={environment.environmentId}
              task={task}
              timeZone={timeZone}
              onEdit={() => onEdit(environment.environmentId, task)}
            />
          ))}
        </SettingsSection>
      ))}
      {populated.length === 0 ? (
        <SettingsGroup>
          {loading ? (
            <ScheduledTaskRowsSkeleton />
          ) : loaded.length > 0 ? (
            <NoScheduledTasks filtered={loaded.some((state) => state.hasTasksElsewhere)} />
          ) : failed.length > 0 ? (
            <SettingsEmpty title={gt`Couldn't load scheduled tasks`} />
          ) : (
            offline.map(({ environment }) => (
              <WorkstationAwayRow key={environment.environmentId} environment={environment} />
            ))
          )}
        </SettingsGroup>
      ) : null}
      {failed.length > 0 || namesOffline || (loading && populated.length > 0) ? (
        <div role="status" className="grid gap-1 px-4 text-xs text-muted-foreground">
          {loading && populated.length > 0 ? <p>{gt`Loading more…`}</p> : null}
          {namesOffline ? <p>{gt`Not connected: ${{ environments: names(offline) }}`}</p> : null}
          {failed.length > 0 ? (
            <SettingsFoldedText
              summary={gt`Couldn't load scheduled tasks: ${{ environments: names(failed) }}`}
            >
              {failed.map((state) => state.error).join("\n")}
            </SettingsFoldedText>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function LinkedTaskUnavailable() {
  const gt = useGT();
  return (
    <SettingsEmpty
      role="status"
      title={gt`This task is not here`}
      description={gt`It was deleted, or it belongs to another project than the one chosen above.`}
    />
  );
}

function NoScheduledTasks({ filtered }: { readonly filtered: boolean }) {
  const gt = useGT();
  return filtered ? (
    <SettingsEmpty
      title={gt`No tasks for this project`}
      description={gt`Choose All projects above to see the others.`}
    />
  ) : (
    <SettingsEmpty
      title={gt`No scheduled tasks yet`}
      description={gt`An agent can run a prompt every morning, once on a set date, or whenever a webhook is called.`}
    />
  );
}

function ScheduledTaskEnvironmentSection({
  environment,
  taskId,
  onEdit,
}: {
  readonly environment: EnvironmentPresentation;
  readonly taskId?: ScheduledTaskId | undefined;
  readonly onEdit: (environmentId: EnvironmentId, task: ScheduledTask) => void;
}) {
  const gt = useGT();
  const { scope } = useSettingsScope();
  const connected =
    environment.connection.phase === "connected" && environment.serverConfig !== null;
  const tasksQuery = useEnvironmentQuery(
    connected
      ? serverEnvironment.scheduledTasksLive({
          environmentId: environment.environmentId,
          input: {},
        })
      : null,
    useMessages(),
  );
  const tasks = tasksQuery.data?.tasks.filter((task) =>
    matchesScheduledTaskScope(scope, environment.environmentId, task.projectId),
  );
  const linkedTask = tasks?.find((task) => task.id === taskId);
  return (
    <SettingsSection title={environment.label} hideTitle>
      {!connected ? (
        <WorkstationAwayRow environment={environment} />
      ) : tasksQuery.error ? (
        <SettingsEmpty title={gt`Couldn't load scheduled tasks`}>
          <SettingsFoldedText summary={gt`Details`}>{tasksQuery.error}</SettingsFoldedText>
        </SettingsEmpty>
      ) : !tasks ? (
        <ScheduledTaskRowsSkeleton />
      ) : (
        <>
          <ReadOnlyTasksNotice environmentId={environment.environmentId} />
          {taskId && !linkedTask ? <LinkedTaskUnavailable /> : null}
          {tasks.length === 0 ? (
            <NoScheduledTasks filtered={(tasksQuery.data?.tasks.length ?? 0) > 0} />
          ) : (
            tasks.map((task) => (
              <ScheduledTaskRow
                key={task.id}
                environmentId={environment.environmentId}
                task={task}
                timeZone={tasksQuery.data?.timeZone}
                onEdit={() => onEdit(environment.environmentId, task)}
              />
            ))
          )}
        </>
      )}
    </SettingsSection>
  );
}

function ReadOnlyTasksNotice({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const readOnly = useEnvironmentScopeDenied(environmentId, AuthOrchestrationOperateScope);
  if (!readOnly) return null;
  return (
    <p className="px-3 py-2 text-xs text-muted-foreground">
      {gt`This connection can view scheduled tasks but cannot change them.`}
    </p>
  );
}

const SKELETON_ROWS = [0, 1] as const;

function ScheduledTaskRowsSkeleton() {
  const gt = useGT();
  return (
    <div role="status" aria-label={gt`Loading scheduled tasks…`}>
      {SKELETON_ROWS.map((row) => (
        <div key={row} aria-hidden className="flex min-h-11 items-center gap-3 px-3 py-2">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton shape="pill" className="h-3.5 w-40" />
            <Skeleton shape="pill" className="h-3 w-56" />
          </div>
          <Skeleton shape="pill" className="h-5 w-9" />
        </div>
      ))}
    </div>
  );
}

const WEBHOOK_URL_CLIPBOARD = {
  target: "webhook URL",
  failureMessage: msg("Couldn't copy webhook URL to the clipboard."),
};

function ScheduledTaskRow({
  environmentId,
  task,
  timeZone,
  onEdit,
}: {
  readonly environmentId: EnvironmentId;
  readonly task: ScheduledTask;
  readonly timeZone: string | undefined;
  readonly onEdit: () => void;
}) {
  const messages = useMessages();
  const locale = useLocale();
  const gt = useGT();
  const canOperate = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(environmentId),
  );
  const readOnly = useEnvironmentScopeDenied(environmentId, AuthOrchestrationOperateScope);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [busy, setBusy] = useState(false);
  const [deliveriesOpen, setDeliveriesOpen] = useState(false);
  const navigate = useNavigate();
  const isWebhook = task.schedule.type === "webhook";
  const httpBaseUrl = useEnvironmentHttpBaseUrl(environmentId);
  const webhook = task.webhook ? webhookAddress(task.webhook, httpBaseUrl, messages) : null;
  const { copyToClipboard: copyWebhookUrl } = useCopyToClipboard({
    target: WEBHOOK_URL_CLIPBOARD,
    onCopy: () => {
      toastManager.add({ type: "success", title: gt`Webhook URL copied`, description: task.title });
    },
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't copy the webhook URL`,
          description: error.message,
        }),
      );
    },
  });
  const toggle = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "scheduled task enabled",
  });
  const run = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "scheduled task run now",
  });
  const remove = useAtomCommand(serverEnvironment.deleteScheduledTask, {
    label: "scheduled task delete",
  });
  const runNow = async () => {
    if (busy || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
    setBusy(true);
    const result = await run({ environmentId, input: { id: task.id } });
    setBusy(false);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't run the scheduled task`,
          description: thrownErrorMessage(squashAtomCommandFailure(result), m) ?? undefined,
        }),
      );
      return;
    }
    // The row says why the run did not start.
    if (result.value.task.lastRunStatus === "failed") return;
    const threadId = result.value.threadId;
    const toastId = toastManager.add({
      type: "success",
      title: gt`Run started`,
      description: task.title,
      ...(threadId
        ? {
            actionProps: {
              children: gt`Open thread`,
              onClick: () => {
                toastManager.close(toastId);
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
                });
              },
            },
          }
        : {}),
    });
  };
  const act = async (action: "toggle" | "delete") => {
    if (busy || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
    if (action === "delete") {
      const message = `${gt`Delete "${{ title: task.title }}"?`}\n${gt`This cannot be undone.`}`;
      const confirmed =
        (await requestConfirmDialog(message, {
          variant: "destructive",
          confirmLabel: gt({ context: "verb, deletes a scheduled task" })`Delete`,
        })) ?? window.confirm(message);
      if (!confirmed) return;
    }
    setBusy(true);
    const moveFocus = focusAfterRemoving(task.id);
    const result =
      action === "toggle"
        ? await toggle({ environmentId, input: { id: task.id, enabled: !task.enabled } })
        : await remove({ environmentId, input: { id: task.id } });
    setBusy(false);
    if (action === "delete" && result._tag === "Success") moveFocus();
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't update scheduled task`,
          description: thrownErrorMessage(squashAtomCommandFailure(result), m) ?? undefined,
        }),
      );
    }
  };
  const schedule = scheduleLabel(
    task.schedule,
    timestampFormat,
    timeZone,
    // The schedule repeats all year, so it names the zone and not today's offset.
    null,
    messages,
    locale,
  );
  const hasThread = task.threadId !== null && scheduledTaskThreadMode(task) !== "new_thread";
  const runFailure = lastRunFailure(task, messages);
  const enabledSwitch = (
    <Switch
      checked={task.enabled}
      disabled={!canOperate}
      aria-label={gt`Enable ${{ title: task.title }}`}
      onCheckedChange={() => void act("toggle")}
    />
  );
  return (
    <SettingsListRow
      {...settingsItemProps(task.id)}
      title={task.title}
      dimmed={!task.enabled}
      onOpen={onEdit}
      subtitle={
        <span className="max-sm:whitespace-normal">
          {schedule}
          {" · "}
          {!task.enabled ? (
            gt`Paused`
          ) : task.lastRunStatus === "running" ? (
            gt({ context: "scheduled task run status" })`Running`
          ) : isWebhook ? (
            gt`Listening`
          ) : task.nextRunAt ? (
            <T>
              Next run <ScheduledRelativeLabel value={task.nextRunAt} />
            </T>
          ) : (
            gt`Not scheduled`
          )}
        </span>
      }
      detail={
        hasThread || task.lastRunStatus === "failed" || task.lastRunStatus === "succeeded" ? (
          <div className="-mt-2 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
            {/* The server records a success once the run has started, and a failure when it fails. */}
            {task.lastRunStatus === "succeeded" ? (
              <span>
                <T>
                  Last run <ScheduledRelativeLabel past value={task.lastRunAt} />
                </T>
              </span>
            ) : null}
            {task.lastRunStatus === "failed" ? (
              runFailure === null ? (
                <SettingsFoldedText
                  summary={
                    <span className="text-destructive">
                      <T>The last run failed</T>
                    </span>
                  }
                >
                  {serverFailureText(task.lastRunError ?? "", messages)}
                </SettingsFoldedText>
              ) : (
                <span className="text-destructive">{runFailure}</span>
              )
            ) : null}
            {task.lastRunStatus === "failed" && task.lastRunAt !== null ? (
              <span>
                <ScheduledRelativeLabel past value={task.lastRunAt} />
              </span>
            ) : null}
            {hasThread && task.threadId !== null ? (
              <ScheduledTaskThreadLink environmentId={environmentId} threadId={task.threadId} />
            ) : null}
          </div>
        ) : null
      }
    >
      {readOnly ? (
        <InertControl reason={gt`This connection can view scheduled tasks but cannot change them.`}>
          {enabledSwitch}
        </InertControl>
      ) : (
        enabledSwitch
      )}
      {readOnly ? null : (
        <Menu>
          <MenuTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                disabled={!canOperate}
                aria-label={gt`Actions for ${{ title: task.title }}`}
              />
            }
          >
            <MoreHorizontalIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={onEdit}>
              <PencilIcon />
              <T>Edit</T>
            </MenuItem>
            {webhook?.copyable ? (
              <MenuItem onClick={() => copyWebhookUrl(webhook.address, undefined)}>
                <CopyIcon />
                <T>Copy webhook URL</T>
              </MenuItem>
            ) : null}
            {isWebhook ? (
              <MenuItem onClick={() => setDeliveriesOpen(true)}>
                <InboxIcon />
                <T>Deliveries</T>
              </MenuItem>
            ) : (
              <MenuItem onClick={() => void runNow()}>
                <PlayIcon />
                <T>Run now</T>
              </MenuItem>
            )}
            <MenuSeparator />
            <MenuItem variant="destructive" onClick={() => void act("delete")}>
              <Trash2Icon />
              <T context="verb, delete the scheduled task">Delete</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      )}
      {deliveriesOpen ? (
        <WebhookDeliveriesDialog
          environmentId={environmentId}
          task={task}
          onClose={() => setDeliveriesOpen(false)}
        />
      ) : null}
    </SettingsListRow>
  );
}

function ScheduledTaskThreadLink({
  environmentId,
  threadId,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const ref = scopeThreadRef(environmentId, threadId);
  const title = useQuietThreadShell(ref)?.title.trim();
  return (
    <Link
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(ref)}
      className="group inline-flex min-h-7 max-w-64 items-center gap-1.5 rounded-md text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-11"
    >
      <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
      <span className="truncate underline-offset-2 group-hover:underline">
        {title || gt`Open thread`}
      </span>
    </Link>
  );
}

function WebhookDeliveriesDialog({
  environmentId,
  task,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly task: ScheduledTask;
  readonly onClose: () => void;
}) {
  const messages = useMessages();
  const gt = useGT();
  const deliveriesQuery = useEnvironmentQuery(
    serverEnvironment.scheduledTaskWebhookDeliveries({
      environmentId,
      input: { id: task.id, acceptAnyOutcome: true },
    }),
    messages,
  );
  const [selectedId, setSelectedId] = useState<ScheduledTaskWebhookDeliverySummary["id"] | null>(
    null,
  );
  const selectedQuery = useEnvironmentQuery(
    selectedId === null
      ? null
      : serverEnvironment.scheduledTaskWebhookDelivery({
          environmentId,
          input: { id: task.id, deliveryId: selectedId, acceptAnyOutcome: true },
        }),
    messages,
  );
  const deliveries = deliveriesQuery.data?.deliveries ?? null;
  const selected = selectedQuery.data?.delivery ?? null;
  const error = selectedId === null ? deliveriesQuery.error : selectedQuery.error;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <T>
              Deliveries · <Var>{task.title}</Var>
            </T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          {selectedId !== null && selected === null && selectedQuery.error === null ? (
            <p className="text-sm text-muted-foreground" role="status">
              <T>Loading delivery…</T>
            </p>
          ) : selected ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className={cn("font-medium", deliveryOutcomeTone(selected.outcome))}>
                  {webhookDeliveryLabel(selected, messages)}
                </span>
                <span>
                  {selected.method} · <ScheduledRelativeLabel past value={selected.receivedAt} />
                </span>
                {selected.signatureVerified ? (
                  <span className="text-muted-foreground">
                    <T>Signature verified</T>
                  </span>
                ) : null}
              </div>
              {selected.error ? (
                <p
                  className={
                    selected.outcome === "filtered"
                      ? "text-sm text-muted-foreground"
                      : "text-sm text-destructive"
                  }
                >
                  {serverFailureText(selected.error, messages)}
                </p>
              ) : null}
              <DeliveryBlock
                title={selected.pendingWindow ? gt`Scheduled run` : gt`Prompt sent to the agent`}
              >
                {selected.renderedPrompt ??
                  (selected.pendingWindow
                    ? gt`Run scheduled when the window closes; no run started yet.`
                    : gt`No run was started for this request.`)}
              </DeliveryBlock>
              {selected.missingFields.length > 0 ? (
                <p className="text-sm text-muted-foreground">
                  {gt`Empty placeholders: ${{ fields: selected.missingFields.join(", ") }}`}
                </p>
              ) : null}
              <DeliveryBlock title={gt`Headers`}>
                {Object.entries(selected.headers)
                  .map(([name, value]) => `${name}: ${value}`)
                  .join("\n")}
              </DeliveryBlock>
              {selected.query ? (
                <DeliveryBlock title={gt`Query`}>{selected.query}</DeliveryBlock>
              ) : null}
              <DeliveryBlock title={selected.bodyTruncated ? gt`Body (truncated)` : gt`Body`}>
                {selected.body || gt`(empty)`}
              </DeliveryBlock>
            </div>
          ) : selectedId !== null ? null : deliveries === null ? (
            <p className="text-sm text-muted-foreground" role="status">
              <T>Loading deliveries…</T>
            </p>
          ) : deliveries.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <T>No requests yet.</T>
            </p>
          ) : (
            <ul className="-mx-2">
              {deliveries.map((delivery) => (
                <li key={delivery.id}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full flex-wrap items-center gap-2 rounded-lg px-2 py-2 text-left text-sm outline-none transition-colors duration-120 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    onClick={() => setSelectedId(delivery.id)}
                  >
                    <span className={cn("font-medium", deliveryOutcomeTone(delivery.outcome))}>
                      {webhookDeliveryLabel(delivery, messages)}
                    </span>
                    <span>{delivery.method}</span>
                    <span className="text-muted-foreground">
                      <ScheduledRelativeLabel past value={delivery.receivedAt} />
                    </span>
                    {delivery.outcome === "filtered" && delivery.error ? (
                      <span className="text-muted-foreground">
                        {serverFailureText(delivery.error, messages)}
                      </span>
                    ) : null}
                    {delivery.missingFields.length > 0 ? (
                      <span className="text-muted-foreground">
                        {gt`${plural(
                          { count: delivery.missingFields.length },
                          {
                            one: part`${{ count: delivery.missingFields.length }} empty placeholder`,
                            other: part`${{ count: delivery.missingFields.length }} empty placeholders`,
                          },
                        )}`}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DialogPanel>
        <DialogFooter>
          {selectedId !== null ? (
            <Button variant="outline" size="sm" onClick={() => setSelectedId(null)}>
              <T>Back</T>
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              aria-disabled={deliveriesQuery.isPending || undefined}
              onClick={deliveriesQuery.refresh}
            >
              <T>Refresh</T>
            </Button>
          )}
          <DialogClose render={<Button size="sm" />}>
            <T>Done</T>
          </DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function DeliveryBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{title}</Label>
      <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap break-all">
        {children}
      </pre>
    </div>
  );
}

function WebhookEndpointField({
  environmentId,
  task,
  autoFocus = false,
}: {
  readonly environmentId: EnvironmentId;
  readonly task: ScheduledTask | null;
  readonly autoFocus?: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const canRotate = useAtomValue(
    serverEnvironment.rotateScheduledTaskWebhookToken.permissionAtom(environmentId),
  );
  const httpBaseUrl = useEnvironmentHttpBaseUrl(environmentId);
  const { copyToClipboard, isCopied } = useCopyToClipboard({ target: WEBHOOK_URL_CLIPBOARD });
  const rotate = useAtomCommand(serverEnvironment.rotateScheduledTaskWebhookToken, {
    label: "scheduled task rotate webhook token",
  });
  const [rotating, setRotating] = useState(false);
  const endpoint = task?.webhook;
  if (task === null || endpoint === undefined) {
    return (
      <p className="text-sm text-muted-foreground">
        <T>The URL appears after you save.</T>
      </p>
    );
  }
  const { address: url, copyable, note } = webhookAddress(endpoint, httpBaseUrl, messages);
  const rotateUrl = async () => {
    const confirmed =
      (await requestConfirmDialog(
        `${gt`Rotate this webhook URL?`}\n${gt`The current URL stops working.`}`,
        {
          variant: "destructive",
          confirmLabel: gt({ context: "verb, replace the webhook URL" })`Rotate`,
        },
      )) ?? window.confirm(gt`Rotate this webhook URL? The current URL stops working.`);
    if (!confirmed) return;
    setRotating(true);
    const result = await rotate({ environmentId, input: { id: task.id } });
    setRotating(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't rotate webhook URL`,
          description: thrownErrorMessage(squashAtomCommandFailure(result), m) ?? undefined,
        }),
      );
    }
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Input
          readOnly
          autoFocus={autoFocus}
          aria-label={gt`Webhook URL`}
          value={url}
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          size="sm"
          variant="outline"
          type="button"
          disabled={!copyable}
          onClick={() => copyToClipboard(url, undefined)}
        >
          <CopyIcon />
          {isCopied ? gt`Copied` : gt`Copy`}
        </Button>
        <Button
          size="sm"
          variant="outline"
          type="button"
          disabled={rotating || !canRotate}
          onClick={() => void rotateUrl()}
        >
          <T context="verb, replace the webhook URL">Rotate</T>
        </Button>
      </div>
      {note !== null ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

/** Shown once a task has got its URL: whatever should start the task needs it next. */
function WebhookCreated({
  environmentId,
  task,
}: {
  readonly environmentId: EnvironmentId;
  readonly task: ScheduledTask;
}) {
  const gt = useGT();
  return (
    <>
      <DialogHeader>
        <DialogTitle>{task.title}</DialogTitle>
        <DialogDescription>
          <T>The task is saved. It runs whenever this URL is called.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <Field label={gt`Webhook URL`}>
          <WebhookEndpointField autoFocus environmentId={environmentId} task={task} />
        </Field>
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button size="sm" />}>
          <T>Done</T>
        </DialogClose>
      </DialogFooter>
    </>
  );
}

function ScheduledTaskEditorDialog({
  initialEnvironmentId,
  task,
  onClose,
}: {
  readonly initialEnvironmentId: EnvironmentId;
  readonly task: ScheduledTask | null;
  readonly onClose: () => void;
}) {
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      open
      // A stray click outside would discard the unsaved draft; Escape and Cancel still close it.
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      {/* The form owns the draft so a keystroke re-renders it, not the dialog chrome. */}
      <DialogPopup className="max-w-xl">
        <ScheduledTaskEditorForm
          initialEnvironmentId={initialEnvironmentId}
          task={task}
          saving={saving}
          onSavingChange={setSaving}
          onClose={onClose}
        />
      </DialogPopup>
    </Dialog>
  );
}

const THREAD_MODE_LABELS: Record<ScheduledTaskThreadMode, string> = {
  new_thread: msg("New thread each run"),
  continue: msg("One thread, continuing the conversation"),
  fresh_session: msg("One thread, fresh session each run"),
};

function useScheduledTaskThread(environmentId: EnvironmentId, threadId: ThreadId | null) {
  const ref = threadId === null ? null : scopeThreadRef(environmentId, threadId);
  const shell = useThreadShell(ref);
  // The shell can omit older settled threads; their family read still carries the row.
  const family = useEnvironmentQuery(
    ref !== null && shell === null ? threadFamilies.familyAtom(environmentId, ref.threadId) : null,
  );
  return shell ?? family.data?.threads.find((row) => row.id === threadId) ?? null;
}

function ScheduledTaskDestination({
  environmentId,
  projectId,
  threadId,
  threadMode,
  disabled,
  onSelect,
  onThreadModeChange,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: string;
  readonly threadId: ThreadId | null;
  readonly threadMode: ScheduledTaskThreadMode;
  readonly disabled: boolean;
  readonly onSelect: (thread: { id: ThreadId; projectId: ProjectId } | null) => void;
  /** Absent on servers that predate thread modes. */
  readonly onThreadModeChange: ((mode: ScheduledTaskThreadMode) => void) | undefined;
}) {
  const messages = useMessages();
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = threadId === null ? null : scopeThreadRef(environmentId, threadId);
  const thread = useScheduledTaskThread(environmentId, threadId);
  const currentLabel =
    ref !== null
      ? thread?.title.trim() || gt`Thread ${{ id: ref.threadId }}`
      : threadMode === "new_thread"
        ? gt`New thread each run`
        : gt`Started by the first run`;
  const shells = useVisibleThreadShells(open);
  // Mounts older settled threads matching the query, which shells may leave out.
  useThreadSearch(open && projectId ? [environmentId] : [], query, {
    titlesOnly: true,
    ...(projectId
      ? { projectIdsByEnvironment: { [environmentId]: [projectId as ProjectId] } }
      : {}),
  });
  const threads = scheduledTaskDestinationThreads(shells, {
    environmentId,
    projectId,
    currentThreadId: threadId,
    query,
  });
  const items: ReadonlyArray<string> = [
    ...(query.trim() ? [] : [NEW_THREAD_DESTINATION]),
    ...(threadId !== null && threadTitleMatchesQuery(currentLabel, query) ? [threadId] : []),
    ...threads.map((row) => row.id),
  ];
  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };
  const detail =
    ref === null
      ? threadMode === "continue"
        ? gt`The first run starts a thread. Later runs continue that conversation.`
        : gt`The first run starts a thread. Later runs post there, each in a fresh session without earlier runs' context.`
      : threadMode === "continue"
        ? gt`Each run continues this conversation, in its workspace and with its current model.`
        : gt`Each run starts a fresh session in this thread, without earlier runs' context.`;
  return (
    <Field label={gt`Destination`} htmlFor="scheduled-task-destination">
      {onThreadModeChange ? (
        <Select
          value={threadMode}
          onValueChange={(value) => onThreadModeChange(value as ScheduledTaskThreadMode)}
        >
          <SelectTrigger size="sm" id="scheduled-task-destination">
            <SelectValue>{messages(THREAD_MODE_LABELS[threadMode])}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {(Object.keys(THREAD_MODE_LABELS) as ScheduledTaskThreadMode[]).map((mode) => (
              <SelectItem key={mode} value={mode}>
                {messages(THREAD_MODE_LABELS[mode])}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : null}
      {!onThreadModeChange || threadMode !== "new_thread" ? (
        <Combobox
          items={items}
          filteredItems={items}
          filter={null}
          autoHighlight
          open={open && !disabled}
          onOpenChange={handleOpenChange}
          value={threadId ?? (threadMode === "new_thread" ? NEW_THREAD_DESTINATION : null)}
          onValueChange={(value) => {
            if (value === NEW_THREAD_DESTINATION) {
              onSelect(null);
              handleOpenChange(false);
              return;
            }
            const picked = threads.find((row) => row.id === value);
            if (picked) onSelect(picked);
            handleOpenChange(false);
          }}
        >
          <ComboboxTrigger
            id={
              onThreadModeChange
                ? "scheduled-task-destination-thread"
                : "scheduled-task-destination"
            }
            aria-label={onThreadModeChange ? gt`Destination thread` : undefined}
            disabled={disabled}
            render={<Button variant="outline" size="sm" />}
            className="w-full justify-between"
          >
            <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-left">{currentLabel}</span>
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </ComboboxTrigger>
          <ComboboxPopup align="start" side="bottom" className="w-80">
            <ComboboxSearchInput
              aria-label={gt`Search threads`}
              placeholder={gt`Search all threads…`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <ComboboxEmpty>
              <T>No threads found.</T>
            </ComboboxEmpty>
            <ComboboxList scrollAreaClassName="max-h-72">
              {items.map((value, index) => (
                <ComboboxItem key={value} index={index} value={value}>
                  <span className="block truncate">
                    {value === NEW_THREAD_DESTINATION
                      ? gt`New thread each run`
                      : value === threadId
                        ? currentLabel
                        : threads.find((row) => row.id === value)?.title || gt`Untitled thread`}
                  </span>
                </ComboboxItem>
              ))}
            </ComboboxList>
          </ComboboxPopup>
        </Combobox>
      ) : null}
      {threadMode !== "new_thread" ? (
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>{detail}</p>
          <p>
            <T>Deleting the thread also deletes this task.</T>
          </p>
        </div>
      ) : null}
    </Field>
  );
}

function ScheduledTaskEditorForm({
  initialEnvironmentId,
  task,
  saving,
  onSavingChange: setSaving,
  onClose,
}: {
  readonly initialEnvironmentId: EnvironmentId;
  readonly task: ScheduledTask | null;
  readonly saving: boolean;
  readonly onSavingChange: (saving: boolean) => void;
  readonly onClose: () => void;
}) {
  const messages = useMessages();
  const locale = useLocale();
  const gt = useGT();
  const { scope, connectedEnvironments } = useSettingsScope();
  const [environmentId, setEnvironmentId] = useState(initialEnvironmentId);
  const environment = useEnvironment(environmentId);
  // Older servers reject one-time schedules, so offer Once only where it can save.
  const offersOnce =
    environment?.serverConfig?.environment.capabilities.oneTimeSchedules === true ||
    task?.schedule.type === "once";
  const offersThreadModes =
    environment?.serverConfig?.environment.capabilities.scheduledTaskThreadModes === true;
  const connected =
    environment?.connection.phase === "connected" && environment.serverConfig !== null;
  const tasksQuery = useEnvironmentQuery(
    connected ? serverEnvironment.scheduledTasksLive({ environmentId, input: {} }) : null,
    messages,
  );
  const allProjects = useProjects();
  const projectsOn = (id: EnvironmentId) =>
    allProjects.filter(
      (project) => project.environmentId === id && matchesScheduledTaskScope(scope, id, project.id),
    );
  const scopedProjects = projectsOn(environmentId);
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const canOperate = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(environmentId),
  );
  const readOnly = useEnvironmentScopeDenied(environmentId, AuthOrchestrationOperateScope);
  const upsertTask = useAtomCommand(serverEnvironment.upsertScheduledTask, {
    label: "scheduled task upsert",
  });
  const [draft, setDraft] = useState<DraftState>(() =>
    task
      ? taskToDraft(task)
      : {
          ...EMPTY_DRAFT,
          projectId: defaultScheduledTaskProjectId(scopedProjects, scope),
        },
  );
  // Pinned first. The chosen project stays listed after it is archived.
  const projects = scopedProjects
    .filter(
      (project) =>
        project.archivedAt == null ||
        project.id === draft.projectId ||
        project.id === task?.projectId,
    )
    .sort((left, right) => Number(right.pinnedAt != null) - Number(left.pinnedAt != null));
  const submissionPending = useRef(false);
  const [created, setCreated] = useState<ScheduledTask | null>(null);
  const [triedToSave, setTriedToSave] = useState(false);
  // Belongs to the draft it was found in, so any change to the form clears it.
  const [problem, setProblem] = useState<{
    readonly draft: DraftState;
    readonly title: string;
    readonly description: string | null;
  } | null>(null);
  const missingTitle = triedToSave && !draft.title.trim();
  const missingPrompt = triedToSave && !draft.prompt.trim();
  const missingDays = draft.scheduleMode === "fixed" && draft.weekdays.size === 0;
  const editingTaskMissing =
    draft.editingId !== null &&
    tasksQuery.data !== null &&
    !tasksQuery.data.tasks.some((entry) => entry.id === draft.editingId);
  const runAtZone = scheduleTimeZoneLabel(tasksQuery.data?.timeZone);
  // A one-time run is entered in this browser's zone, a repeating one in the workstation's.
  const deviceZone = scheduleTimeZoneLabel(new Intl.DateTimeFormat().resolvedOptions().timeZone);
  const liveTask = tasksQuery.data
    ? (tasksQuery.data.tasks.find((entry) => entry.id === draft.editingId) ?? null)
    : task;
  const selectedProjectId = draft.projectId || projects[0]?.id || "";
  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const automaticBaseRef =
    draft.workspaceMode === "worktree" && !trimAsciiWhitespace(draft.baseRef);
  const automaticBaseRefs = usePaginatedBranches({
    environmentId,
    cwd: automaticBaseRef ? (selectedProject?.workspaceRoot ?? null) : null,
    query: "",
  });
  const worktreeBaseRef = scheduledTaskWorktreeBaseRef(draft.baseRef, automaticBaseRefs.refs);
  // Until the project's refs load, the automatic base would save as `main`. A failed lookup falls back to it.
  const automaticBaseRefLoading =
    automaticBaseRef &&
    selectedProject !== undefined &&
    automaticBaseRefs.data === null &&
    automaticBaseRefs.error === null;
  const instanceEntries = providerInstanceEntriesFor(
    providers,
    settings,
    selectedProject?.id ?? null,
  );

  const firstInstance = instanceEntries[0];
  const draftSelection = draft.modelSelection;
  const activeSelection =
    draftSelection &&
    instanceEntries.some((entry) => entry.instanceId === draftSelection.instanceId && entry.enabled)
      ? draftSelection
      : scheduledTaskDefaultModel(settings, selectedProject ?? null, instanceEntries);
  const activeInstanceId =
    activeSelection?.instanceId ?? firstInstance?.instanceId ?? ("" as ProviderInstanceId);
  const activeModel = activeSelection?.model ?? "";
  const boundThread = useScheduledTaskThread(
    environmentId,
    draft.threadId ? (draft.threadId as ThreadId) : null,
  );
  // Bound runs use the thread's current model, so the locked picker shows that one.
  const shownSelection = draft.threadId
    ? (boundThread?.modelSelection ?? null)
    : { instanceId: activeInstanceId, model: activeModel };
  const shownInstanceId = shownSelection?.instanceId ?? activeInstanceId;
  const shownModel = shownSelection?.model ?? "";
  const activeEntry = instanceEntries.find((entry) => entry.instanceId === activeInstanceId);
  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    providers,
    shownInstanceId,
    shownModel,
  );

  const reportFailure = (title: string, description: string | null) =>
    setProblem({ draft, title, description });

  const submit = async () => {
    if (
      !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope) ||
      submissionPending.current ||
      saving ||
      editingTaskMissing ||
      !connected ||
      tasksQuery.data === null ||
      automaticBaseRefLoading
    )
      return;
    setTriedToSave(true);
    setProblem(null);
    const missingField = !draft.title.trim()
      ? "scheduled-task-title"
      : !draft.prompt.trim()
        ? "scheduled-task-prompt"
        : missingDays
          ? "scheduled-task-days"
          : null;
    if (missingField !== null) {
      document.getElementById(missingField)?.focus();
      return;
    }
    const selection = activeSelection;
    if (!projects.some((project) => project.id === selectedProjectId) || selection === null) {
      reportFailure(gt`Scheduled task is incomplete`, gt`Choose a project and a model.`);
      return;
    }
    const parsedFilters = parseWebhookFilterDrafts(draft.filters, m);
    if (draft.scheduleMode === "webhook" && "error" in parsedFilters) {
      reportFailure(gt`Invalid filter`, parsedFilters.error);
      return;
    }
    const schedule = scheduleFromDraft(draft);
    if (schedule === null) {
      const [error] = scheduleDraftErrors(draft);
      if (error) reportFailure(error.title, error.description);
      return;
    }
    if (
      schedule.type === "webhook" &&
      schedule.signature &&
      (!schedule.signature.header || !isSigningKeyName(schedule.signature.secretEnv))
    ) {
      reportFailure(
        gt`Signature settings are incomplete`,
        gt`Enter the signature header and a valid environment variable name.`,
      );
      return;
    }
    if (
      schedule.type === "interval" &&
      (!Number.isSafeInteger(schedule.everyMs) || schedule.everyMs < MIN_SCHEDULED_TASK_INTERVAL_MS)
    ) {
      reportFailure(gt`Invalid interval`, gt`Enter an interval of at least one minute.`);
      return;
    }
    if (schedule.type === "once" && !offersOnce) {
      reportFailure(
        gt`Once is not available here`,
        gt`This workstation runs an older z3code. Update it to schedule a one-time task, or pick another schedule.`,
      );
      return;
    }
    const checkoutPath = draft.existingWorktreePath.trim();
    if (!draft.threadId && draft.workspaceMode === "existing_worktree" && !checkoutPath) {
      reportFailure(gt`Checkout path is required`, gt`Enter the path of the checkout to run in.`);
      return;
    }
    const workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy =
      draft.workspaceMode === "root" ||
      (draft.workspaceMode === "existing_worktree" && !checkoutPath)
        ? { type: "root" }
        : draft.workspaceMode === "existing_worktree"
          ? { type: "existing_worktree", worktreePath: checkoutPath }
          : {
              type: "worktree",
              baseRef: worktreeBaseRef,
            };
    const input: ScheduledTaskUpsertInput = {
      ...(draft.editingId ? { id: draft.editingId as ScheduledTaskId, requireExisting: true } : {}),
      title: draft.title.trim(),
      prompt: draft.prompt.trim(),
      enabled: draft.enabled,
      schedule,
      projectId: selectedProjectId as ProjectId,
      threadId: draft.threadId ? (draft.threadId as ThreadId) : null,
      ...(draft.threadId === "" && draft.savedThreadId !== "" ? { unbindThread: true } : {}),
      ...(offersThreadModes ? { threadMode: draft.threadMode } : {}),
      workspaceStrategy,
      modelSelection: selection,
      runtimeMode: draft.runtimeMode,
      interactionMode: draft.interactionMode,
      creationSource: "web",
    };
    // Lock before React renders, and keep successful creates locked until the form closes.
    submissionPending.current = true;
    setSaving(true);
    const result = await upsertTask({ environmentId, input });
    setSaving(false);
    if (result._tag === "Failure") {
      submissionPending.current = false;
      if (!isAtomCommandInterrupted(result)) {
        reportFailure(
          gt`Couldn't save scheduled task`,
          thrownErrorMessage(squashAtomCommandFailure(result), m),
        );
      }
      return;
    }
    // A URL that did not exist before is what the user needs next, so it takes the form's place.
    if (result.value.task.webhook && !task?.webhook) setCreated(result.value.task);
    else onClose();
  };

  if (created !== null) {
    return (
      <WebhookCreated
        environmentId={environmentId}
        task={tasksQuery.data?.tasks.find((entry) => entry.id === created.id) ?? created}
      />
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {readOnly ? gt`Scheduled task` : draft.editingId ? gt`Edit task` : gt`New task`}
        </DialogTitle>
        {readOnly ? (
          <DialogDescription>
            {gt`This connection can view scheduled tasks but cannot change them.`}
          </DialogDescription>
        ) : null}
      </DialogHeader>

      <DialogPanel>
        <div className="min-w-0 space-y-5">
          {!connected ? (
            <p className="text-sm text-destructive">
              <T>Reconnect this workstation before saving.</T>
            </p>
          ) : null}
          {tasksQuery.error ? (
            <p className="text-sm text-destructive" role="status">
              {tasksQuery.error}
            </p>
          ) : null}
          {editingTaskMissing ? (
            <p className="text-xs text-destructive" role="status">
              <T>This scheduled task no longer exists.</T>
            </p>
          ) : null}
          <Field
            label={gt`Name`}
            htmlFor="scheduled-task-title"
            error={missingTitle ? gt`Enter a name.` : undefined}
          >
            <Input
              id="scheduled-task-title"
              readOnly={readOnly}
              disabled={saving}
              aria-invalid={missingTitle || undefined}
              placeholder={gt`e.g. Morning issue review`}
              value={draft.title}
              onChange={(event) =>
                setDraft((current) => ({ ...current, title: event.target.value }))
              }
            />
          </Field>

          <Field
            label={gt`Prompt`}
            htmlFor="scheduled-task-prompt"
            error={missingPrompt ? gt`Enter a prompt.` : undefined}
          >
            <Textarea
              id="scheduled-task-prompt"
              readOnly={readOnly}
              disabled={saving}
              aria-invalid={missingPrompt || undefined}
              className="max-h-64 overflow-y-auto"
              placeholder={gt`What should the agent do each time this runs?`}
              value={draft.prompt}
              onChange={(event) =>
                setDraft((current) => ({ ...current, prompt: event.target.value }))
              }
            />
          </Field>

          {/* Fieldsets default to min-width: min-content, which lets one wide control widen the form past the dialog. */}
          <fieldset disabled={saving || readOnly} className="min-w-0 space-y-5">
            <div className="space-y-3">
              {task?.schedule.type === "interval" &&
              task.schedule.everyMs < MIN_SCHEDULED_TASK_INTERVAL_MS ? (
                <p className="text-sm text-muted-foreground" role="status">
                  <T>
                    This task runs more often than once a minute. Saving changes it to one minute.
                  </T>
                </p>
              ) : null}
              {/* Wraps the toggle below the label when both don't fit, as on phones. */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>
                  <T>Schedule</T>
                </Label>
                <ToggleGroup
                  aria-label={gt`Schedule type`}
                  value={[draft.scheduleMode]}
                  onValueChange={(values) => {
                    const mode = values[0] as ScheduleMode | undefined;
                    if (
                      mode === "fixed" ||
                      mode === "once" ||
                      mode === "interval" ||
                      mode === "webhook"
                    )
                      setDraft((current) => {
                        const suggested =
                          mode === "once" && !current.runAt
                            ? new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000)
                            : null;
                        return {
                          ...current,
                          scheduleMode: mode,
                          // Keep the instant too, so an hour that repeats when clocks go back stays exact.
                          ...(suggested === null
                            ? {}
                            : {
                                runAt: toDateTimeLocalValue(suggested),
                                savedRunAt: suggested.toISOString(),
                              }),
                          prompt:
                            mode === "webhook" && !current.prompt.trim()
                              ? defaultWebhookPrompt(messages)
                              : current.prompt,
                        };
                      });
                  }}
                >
                  <Toggle value="fixed">
                    <T>At a time</T>
                  </Toggle>
                  {offersOnce || draft.scheduleMode === "once" ? (
                    <Toggle value="once">
                      <T>Once</T>
                    </Toggle>
                  ) : null}
                  <Toggle value="interval">
                    <T>Every interval</T>
                  </Toggle>
                  <Toggle value="webhook">
                    <T>On webhook</T>
                  </Toggle>
                </ToggleGroup>
              </div>

              {draft.scheduleMode === "webhook" ? (
                <div className="space-y-4">
                  <WebhookEndpointField environmentId={environmentId} task={liveTask} />
                  <p className="text-xs text-muted-foreground">
                    {gt`Each request runs the prompt. Use ${{ bodyPath: "{{body.path}}" }}, ${{ headerName: "{{headers.name}}" }}, ${{ queryName: "{{query.name}}" }}, ${{ body: "{{body}}" }} or ${{ request: "{{request}}" }} in the prompt; only what it names reaches the agent.`}
                  </p>
                  <div className="-mx-3">
                    <SettingsFold
                      summary={gt`Filters, duplicates, signature`}
                      defaultOpen={
                        readOnly ||
                        draft.filters.length > 0 ||
                        draft.replayKey !== "" ||
                        draft.coalesceKey !== "" ||
                        draft.signatureEnabled
                      }
                    >
                      <div className="space-y-4 px-3 pt-1 pb-2">
                        <WebhookFiltersField
                          filters={draft.filters}
                          onChange={(filters) => setDraft((current) => ({ ...current, filters }))}
                        />
                        <Field
                          label={gt`Duplicate request key`}
                          hint={gt`template, optional`}
                          htmlFor="scheduled-task-replay-key"
                        >
                          <Input
                            id="scheduled-task-replay-key"
                            placeholder="{{headers.delivery-id}}"
                            value={draft.replayKey}
                            onChange={(event) =>
                              setDraft((current) => ({ ...current, replayKey: event.target.value }))
                            }
                          />
                        </Field>
                        <p className="text-xs text-muted-foreground">
                          <T>Requests with the same key run only once within 7 days.</T>
                        </p>
                        <Field
                          label={gt`Combine requests by`}
                          hint={gt`template, optional`}
                          htmlFor="scheduled-task-coalesce-key"
                        >
                          <Input
                            id="scheduled-task-coalesce-key"
                            placeholder="{{body.id}}"
                            value={draft.coalesceKey}
                            onChange={(event) =>
                              setDraft((current) => ({
                                ...current,
                                coalesceKey: event.target.value,
                              }))
                            }
                          />
                        </Field>
                        <Field
                          label={gt`Wait before running`}
                          hint={gt`seconds, 10–3600`}
                          htmlFor="scheduled-task-coalesce-window"
                        >
                          <Input
                            id="scheduled-task-coalesce-window"
                            type="number"
                            nativeInput
                            min={10}
                            max={3600}
                            placeholder="120"
                            value={draft.coalesceWindowSeconds}
                            onChange={(event) =>
                              setDraft((current) => ({
                                ...current,
                                coalesceWindowSeconds: event.target.value,
                              }))
                            }
                          />
                        </Field>
                        <p className="text-xs text-muted-foreground">
                          <T>
                            Requests with the same key that arrive within this time run once, with
                            the latest one. A request without a key runs on its own.
                          </T>
                        </p>
                        <div className="flex items-center justify-between gap-4">
                          <div className="min-w-0 space-y-1">
                            <Label htmlFor="scheduled-task-signature">
                              <T>Require signature</T>
                            </Label>
                            <p className="text-sm text-muted-foreground">
                              <T>
                                Reject requests without a valid HMAC-SHA256 signature of the body.
                              </T>
                            </p>
                          </div>
                          <Switch
                            id="scheduled-task-signature"
                            disabled={saving || readOnly}
                            checked={draft.signatureEnabled}
                            onCheckedChange={(signatureEnabled) =>
                              setDraft((current) => ({ ...current, signatureEnabled }))
                            }
                          />
                        </div>
                        {draft.signatureEnabled ? (
                          <div className="grid gap-3 sm:grid-cols-2">
                            <Field label={gt`Header`} htmlFor="scheduled-task-signature-header">
                              <Input
                                id="scheduled-task-signature-header"
                                value={draft.signatureHeader}
                                onChange={(event) =>
                                  setDraft((current) => ({
                                    ...current,
                                    signatureHeader: event.target.value,
                                  }))
                                }
                              />
                            </Field>
                            <Field label={gt`Prefix`} htmlFor="scheduled-task-signature-prefix">
                              <Input
                                id="scheduled-task-signature-prefix"
                                value={draft.signaturePrefix}
                                placeholder={gt`None`}
                                onChange={(event) =>
                                  setDraft((current) => ({
                                    ...current,
                                    signaturePrefix: event.target.value,
                                  }))
                                }
                              />
                            </Field>
                            <Field label={gt`Encoding`} htmlFor="scheduled-task-signature-encoding">
                              <Select
                                value={draft.signatureEncoding}
                                onValueChange={(value) =>
                                  setDraft((current) => ({
                                    ...current,
                                    signatureEncoding: value === "base64" ? "base64" : "hex",
                                  }))
                                }
                              >
                                <SelectTrigger size="sm" id="scheduled-task-signature-encoding">
                                  <SelectValue>{draft.signatureEncoding}</SelectValue>
                                </SelectTrigger>
                                <SelectPopup>
                                  <SelectItem value="hex">hex</SelectItem>
                                  <SelectItem value="base64">base64</SelectItem>
                                </SelectPopup>
                              </Select>
                            </Field>
                            <Field
                              label={gt`Signing key environment variable`}
                              htmlFor="scheduled-task-signature-secret"
                            >
                              <Input
                                id="scheduled-task-signature-secret"
                                spellCheck={false}
                                autoComplete="off"
                                value={draft.signatureSecretEnv}
                                onChange={(event) =>
                                  setDraft((current) => ({
                                    ...current,
                                    signatureSecretEnv: event.target.value,
                                  }))
                                }
                              />
                            </Field>
                          </div>
                        ) : null}
                      </div>
                    </SettingsFold>
                  </div>
                </div>
              ) : draft.scheduleMode === "once" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor="scheduled-task-run-at">
                    <T>Run on</T>
                  </Label>
                  <Input
                    type="datetime-local"
                    id="scheduled-task-run-at"
                    aria-describedby={
                      deviceZone === undefined ? undefined : "scheduled-task-run-at-zone"
                    }
                    nativeInput
                    className="w-56"
                    value={draft.runAt}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, runAt: event.target.value }))
                    }
                  />
                  {deviceZone === undefined ? null : (
                    <span id="scheduled-task-run-at-zone" className="text-xs text-muted-foreground">
                      {deviceZone}
                    </span>
                  )}
                </div>
              ) : draft.scheduleMode === "fixed" ? (
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="scheduled-task-time">
                      <T>Run at</T>
                    </Label>
                    <Input
                      type="time"
                      id="scheduled-task-time"
                      aria-describedby={
                        runAtZone === undefined ? undefined : "scheduled-task-time-zone"
                      }
                      nativeInput
                      className="w-32 max-sm:w-36"
                      value={draft.timeOfDay}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, timeOfDay: event.target.value }))
                      }
                    />
                    {runAtZone === undefined ? null : (
                      <span id="scheduled-task-time-zone" className="text-xs text-muted-foreground">
                        {runAtZone}
                      </span>
                    )}
                    <span className="text-xs text-muted-foreground">
                      <T context="between the run time and the weekday buttons, as in Run at 9:00 on Mon Wed">
                        on
                      </T>
                    </span>
                  </div>
                  <ToggleGroup
                    multiple
                    variant="outline"
                    size="sm"
                    aria-label={gt`Days to run`}
                    aria-describedby={missingDays ? "scheduled-task-days-missing" : undefined}
                    value={[...draft.weekdays].map(String)}
                    onValueChange={(values) =>
                      setDraft((current) => ({
                        ...current,
                        weekdays: new Set(values.map(Number)),
                      }))
                    }
                  >
                    {WEEKDAY_ORDER.map((day, index) => (
                      <Toggle
                        key={day}
                        id={index === 0 ? "scheduled-task-days" : undefined}
                        value={String(day)}
                        aria-label={weekdayShortLabel(day, locale)}
                      >
                        {messages(WEEKDAY_SHORT[day])}
                      </Toggle>
                    ))}
                  </ToggleGroup>
                  {missingDays ? (
                    <p
                      id="scheduled-task-days-missing"
                      role="status"
                      className="-mt-1 basis-full text-xs text-destructive"
                    >
                      <T>Choose at least one day.</T>
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Label htmlFor="scheduled-task-interval">
                    <T>Run every</T>
                  </Label>
                  <Input
                    type="number"
                    id="scheduled-task-interval"
                    nativeInput
                    min={1}
                    step="any"
                    className="w-24"
                    value={draft.intervalMinutes}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, intervalMinutes: event.target.value }))
                    }
                  />
                  <span className="text-xs text-muted-foreground">
                    {gt`${plural(
                      { count: Number(draft.intervalMinutes) },
                      {
                        one: "minute",
                        other: "minutes",
                      },
                    )}`}
                  </span>
                </div>
              )}
            </div>

            {connectedEnvironments.length > 1 ? (
              <Field label={gt`Runs on`} htmlFor="scheduled-task-environment">
                <Select
                  value={environmentId}
                  disabled={task !== null || saving}
                  onValueChange={(id) => {
                    const next = connectedEnvironments.find((entry) => entry.environmentId === id);
                    if (!next) return;
                    setEnvironmentId(next.environmentId);
                    setDraft((current) => ({
                      ...unbindDraftFromThread(current),
                      projectId: defaultScheduledTaskProjectId(
                        projectsOn(next.environmentId),
                        scope,
                      ),
                      modelSelection: null,
                      baseRef: "",
                      existingWorktreePath: "",
                    }));
                  }}
                >
                  <SelectTrigger id="scheduled-task-environment" size="sm">
                    <SelectValue>
                      <span className="flex min-w-0 items-center gap-2">
                        <EnvironmentMachineIcon
                          kind={resolveEnvironmentMachineKind(environment?.serverConfig ?? null)}
                          className="size-4"
                        />
                        <span className="truncate">
                          {environment
                            ? settingsScopeEnvironmentLabel(environment, connectedEnvironments)
                            : gt`Unavailable workstation`}
                        </span>
                      </span>
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {connectedEnvironments.map((entry) => {
                      const { secondary } = settingsScopeEnvironmentLabels(
                        entry,
                        connectedEnvironments,
                      );
                      return (
                        <SelectItem
                          key={entry.environmentId}
                          value={entry.environmentId}
                          label={entry.label}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <EnvironmentMachineIcon
                              kind={resolveEnvironmentMachineKind(entry.serverConfig)}
                              className="size-4"
                            />
                            <span className="min-w-0">
                              <span className="block truncate">{entry.label}</span>
                              {secondary ? (
                                <span className="block max-w-72 truncate text-xs text-muted-foreground">
                                  {secondary}
                                </span>
                              ) : null}
                            </span>
                          </span>
                        </SelectItem>
                      );
                    })}
                  </SelectPopup>
                </Select>
              </Field>
            ) : null}
            <Field label={gt`Project`} htmlFor="scheduled-task-project">
              <Select
                value={selectedProjectId}
                onValueChange={(projectId) =>
                  setDraft((current) => changeDraftProject(current, projectId ?? ""))
                }
              >
                <SelectTrigger size="sm" id="scheduled-task-project">
                  <SelectValue placeholder={gt`Select a project`}>
                    {selectedProject && projectDisplayName(selectedProject, messages)}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {projects.map((project) => (
                    <SelectItem
                      key={project.id}
                      value={project.id}
                      label={projectDisplayName(project, messages)}
                    >
                      <span className="block truncate">
                        {projectDisplayName(project, messages)}
                      </span>
                      {allProjects.some(
                        (other) =>
                          other.title === project.title &&
                          (other.environmentId !== project.environmentId ||
                            other.id !== project.id),
                      ) ? (
                        <span className="block max-w-72 truncate text-xs text-muted-foreground">
                          {project.workspaceRoot}
                        </span>
                      ) : null}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </Field>

            <ScheduledTaskDestination
              environmentId={environmentId}
              projectId={selectedProjectId}
              threadId={draft.threadId ? (draft.threadId as ThreadId) : null}
              threadMode={draft.threadMode}
              disabled={saving || !connected}
              onSelect={(thread) =>
                setDraft((current) =>
                  thread === null
                    ? { ...unbindDraftFromThread(current), threadMode: "new_thread" }
                    : moveDraftToThread(current, thread),
                )
              }
              onThreadModeChange={
                offersThreadModes
                  ? (threadMode) =>
                      setDraft((current) => ({
                        ...(threadMode === "new_thread" ? unbindDraftFromThread(current) : current),
                        threadMode,
                      }))
                  : undefined
              }
            />

            {/* A run in a chosen thread uses that thread's workspace. */}
            {draft.threadId ? null : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={gt`Workspace`} htmlFor="scheduled-task-workspace">
                  <Select
                    value={draft.workspaceMode}
                    onValueChange={(value) =>
                      setDraft((current) => ({ ...current, workspaceMode: value as WorkspaceMode }))
                    }
                  >
                    <SelectTrigger size="sm" id="scheduled-task-workspace">
                      <SelectValue>
                        {messages(WORKSPACE_MODE_LABELS[draft.workspaceMode])}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="worktree">
                        <T>Create a new worktree</T>
                      </SelectItem>
                      <SelectItem value="root">
                        <T>Use the project checkout</T>
                      </SelectItem>
                      <SelectItem value="existing_worktree">
                        <T>Use a specific checkout</T>
                      </SelectItem>
                    </SelectPopup>
                  </Select>
                </Field>

                {draft.workspaceMode === "worktree" ? (
                  <Field label={gt`Base branch`} htmlFor="scheduled-task-base-ref">
                    <WorktreeBaseBranchPicker
                      key={`${environmentId}:${selectedProjectId}`}
                      id="scheduled-task-base-ref"
                      environmentId={environmentId}
                      cwd={selectedProject?.workspaceRoot ?? null}
                      value={automaticBaseRefLoading ? "" : worktreeBaseRef}
                      onValueChange={(baseRef) => setDraft((current) => ({ ...current, baseRef }))}
                      disabled={saving || !connected}
                    />
                  </Field>
                ) : null}
                {draft.workspaceMode === "existing_worktree" ? (
                  <Field label={gt`Checkout path`} htmlFor="scheduled-task-checkout">
                    <Input
                      id="scheduled-task-checkout"
                      value={draft.existingWorktreePath}
                      placeholder="/path/to/checkout"
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          existingWorktreePath: resolvePastedPath(
                            current.existingWorktreePath,
                            event.target.value,
                          ),
                        }))
                      }
                    />
                  </Field>
                ) : null}
              </div>
            )}

            <Field label={gt`Model`}>
              <div className="flex flex-wrap items-center gap-1.5">
                <ProviderModelPicker
                  environmentId={environmentId}
                  // The saved selection only seeds new threads; bound runs ignore it.
                  disabled={saving || !connected || draft.threadId !== ""}
                  activeInstanceId={shownInstanceId}
                  model={shownModel}
                  lockedProvider={null}
                  instanceEntries={instanceEntries}
                  modelOptionsByInstance={modelOptionsByInstance}
                  isComposerOwned={false}
                  {...SETTINGS_PICKER_TRIGGER}
                  onInstanceModelChange={(instanceId, model) => {
                    if (
                      instanceId === activeSelection?.instanceId &&
                      model === activeSelection.model
                    )
                      return;
                    setDraft((current) => ({
                      ...current,
                      modelSelection: createModelSelection(instanceId, model),
                    }));
                  }}
                />
                {!draft.threadId && activeSelection && activeEntry ? (
                  <TraitsPicker
                    provider={activeEntry.driverKind}
                    models={activeEntry.models}
                    model={activeModel}
                    modelOptions={activeSelection.options ?? []}
                    allowPromptInjectedEffort={false}
                    includePlanAgent={selectsPlanAgent(activeSelection.options)}
                    disabled={saving || !connected}
                    {...SETTINGS_PICKER_TRIGGER}
                    onModelOptionsChange={(options) =>
                      setDraft((current) => ({
                        ...current,
                        modelSelection: createModelSelection(
                          activeInstanceId,
                          activeModel,
                          options,
                        ),
                      }))
                    }
                  />
                ) : null}
              </div>
            </Field>

            {task !== null ? (
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="scheduled-task-enabled">
                  <T>Enabled</T>
                </Label>
                <Switch
                  id="scheduled-task-enabled"
                  disabled={saving || readOnly}
                  checked={draft.enabled}
                  onCheckedChange={(enabled) => setDraft((current) => ({ ...current, enabled }))}
                />
              </div>
            ) : null}
          </fieldset>
        </div>
      </DialogPanel>

      <DialogFooter>
        {problem !== null && problem.draft === draft ? (
          <div role="alert" className="min-w-0 flex-1 text-xs text-destructive">
            <p className="font-medium">{problem.title}</p>
            <p className="wrap-anywhere">{problem.description}</p>
          </div>
        ) : null}
        <DialogClose render={<Button variant="outline" size="sm" disabled={saving} />}>
          {readOnly ? gt({ context: "button, closes the dialog" })`Close` : <T>Cancel</T>}
        </DialogClose>
        {readOnly ? null : (
          <Button
            size="sm"
            disabled={
              !canOperate ||
              saving ||
              editingTaskMissing ||
              !connected ||
              !tasksQuery.data ||
              automaticBaseRefLoading
            }
            onClick={() => void submit()}
          >
            {draft.editingId ? gt`Save task` : gt`Create task`}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
