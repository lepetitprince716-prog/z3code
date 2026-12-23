import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { T, useGT, useMessages } from "gt-react";
import { m } from "../i18n/messages";
import { ThreadContextDragGhost } from "./chat/ThreadContextDragGhost";

import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import {
  canCreateProjectInEnvironment,
  getNewProjectPathPreview,
  getAddProjectInitialQuery,
} from "@t3tools/client-runtime/operations/projects";
import { connectionStatusText } from "@t3tools/client-runtime/connection";
import { threadChipCopyTarget } from "@t3tools/client-runtime/thread-reference";
import {
  canPreloadBrowsePath,
  createBrowseNavigationCoordinator,
  filterFilesystemBrowseEntries,
  getFilesystemBrowsePath,
  getFilesystemBrowseTabCompletion,
} from "@t3tools/client-runtime/state/filesystem";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  AuthFilesystemReadScope,
  type EnvironmentId,
  type FilesystemBrowseResult,
  type Project,
  resolveEnvironmentMachineKind,
  type ScopedProjectRef,
} from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { useNavigate, useRouter } from "@tanstack/react-router";
import {
  InboxIcon,
  BotIcon,
  ChartNoAxesColumnIcon,
  ChevronRightIcon,
  CornerLeftUpIcon,
  FileSearchIcon,
  FolderGit2Icon,
  FolderIcon,
  FolderPlusIcon,
  MessageCircleQuestionIcon,
  MessageSquareDashedIcon,
  LinkIcon,
  ListTodoIcon,
  RotateCcwIcon,
  SettingsIcon,
  MonitorIcon,
  PinIcon,
  PinOffIcon,
  SquarePenIcon,
  TextSearchIcon,
} from "lucide-react";
import { openThreadFind } from "./chat/threadFindStore";
import {
  useDeferredValue,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { LegendListRef } from "@legendapp/list/react";
import { useAtomValue } from "@effect/atom-react";

import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { openTasksDialog, useTasksEntryTarget } from "./tasks/TasksDialog";
import { copyThreadReference } from "../lib/copyThreadReference";
import { moveDraftToProject } from "../lib/moveDraftToProject";
import {
  queueWorkspaceFocusFromPalette,
  restoreWorkspaceFocusFromPalette,
} from "../lib/workspaceFocus";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useClientSettings } from "../hooks/useSettings";
import { useStableCallback } from "../hooks/useStableCallback";
import { filesystemEnvironment, useFilesystemReadAccess } from "../state/filesystem";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { threadEnvironment } from "../state/threads";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentsWithScope,
} from "~/state/session";

import { useAtomCommand } from "../state/use-atom-command";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { useAtomQueryRunner } from "../state/use-atom-query-runner";
import { useScratchProject } from "../hooks/useScratchProject";
import { useNewProject } from "../hooks/useNewProject";
import { useSetEnvironmentPinned } from "../hooks/useEnvironmentPin";
import { useOrderWhileOpen } from "../hooks/useOrderWhileOpen";
import { reportProjectFailure, useProjectPin } from "../hooks/useProjectGroupUpdate";
import { useEnvironments } from "../state/environments";
import {
  useDescendantSubagentShells,
  useProjects,
  useQuietThreadProjection,
  useVisibleThreadShells,
  waitForProject,
} from "../state/entities";
import { hasAnyThreadSubagents } from "@t3tools/client-runtime/state/thread-subagents";
import { filterSearchableThreads } from "@t3tools/client-runtime/state/thread-search";
import { toggleInbox } from "./inbox/inboxStore";
import { openNextWaitingThread, waitingThreadCountAtom } from "./sidebar/waitingThreads";
import { resolveThreadActionProjectRef, startNewThreadFromContext } from "../lib/chatThreadActions";
import {
  appendBrowsePathSegment,
  findProjectByPath,
  getBrowseDirectoryPath,
  hasTrailingPathSeparator,
  inferProjectTitleFromPath,
  isExplicitRelativeProjectPath,
  isFilesystemBrowseQuery,
  isScratchProject,
  isUnsupportedWindowsProjectPath,
  resolveProjectPathForDispatch,
} from "@t3tools/client-runtime/state/projects";
import { resolvePastedPath } from "@t3tools/shared/path";
import {
  dispatchCommandPalette,
  getCommandPaletteReturnFocus,
  useCommandPaletteMount,
  useCommandPalettePopupMount,
  useCommandPaletteStore,
} from "../commandPaletteStore";
import { useRightPanelStore } from "../rightPanelStore";
import { getLatestThreadForProject, sortThreads } from "@t3tools/client-runtime/state/thread-sort";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { cn, isMacPlatform, newProjectId } from "../lib/utils";
import { buildThreadRouteParams } from "../threadRoutes";
import {
  resolveCommandPaletteProject,
  buildBrowseGroups,
  buildRootGroups,
  buildCommandPaletteRows,
  enumerateCommandPaletteItems,
  newThreadNoProjectIndex,
  findHighlightedCommandPaletteItem,
  type CommandPaletteActionItem,
  type CommandPaletteOpenIntent,
  type CommandPaletteProject,
  type CommandPaletteReturnContext,
  type CommandPaletteSubmenuItem,
  type CommandPaletteView,
  filterCommandPaletteGroups,
  buildNestedSearchItems,
  getCommandPaletteInputPlaceholder,
  getCommandPaletteMode,
  ITEM_ICON_CLASS,
  RECENT_THREAD_LIMIT,
  createCommandPaletteSearchState,
  type CommandPaletteGroup,
  resolveAddProjectEntry,
  type AddProjectEnvironmentOption,
  getEnvironmentBrowsePlatform,
  reduceCommandPaletteSearchState,
  type SearchOverlayMode,
} from "./CommandPalette.logic";
import { resolveEnvironmentOptionLabel } from "./BranchToolbar.logic";
import { CommandPaletteContent, type PendingInputSelection } from "./CommandPaletteContent";
import {
  selectCommandPaletteClientSettings,
  useEnvironmentLookups,
  useProjectLookups,
  useSortedProjectGroups,
} from "./CommandPaletteLookups";
import {
  buildNewThreadInProjectItems,
  buildProjectSearchItems,
  newThreadInValue,
} from "./CommandPaletteProjectItems";
import { CommandPaletteSubmitButton, NewProjectSummary } from "./CommandPaletteAddProject";
import { useCommandPaletteThreadActions } from "./CommandPaletteThreadActions";
import { useCommandPaletteThreadItems } from "./CommandPaletteThreadItems";
import { useCommandPaletteSettingsItems } from "./CommandPaletteSettingsItems";
import { useCommandPaletteThemeItems } from "./CommandPaletteThemeItems";
import {
  CommandPaletteVirtualizedResults,
  scrollCommandPaletteRowIntoView,
} from "./CommandPaletteResults";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { ProjectFilePicker } from "./files/ProjectFilePicker";
import { ProjectContentSearchDialog } from "./search/ProjectContentSearchDialog";
import { primaryServerKeybindingsAtom } from "../state/server";
import { resolveShortcutCommand, threadJumpIndexFromCommand } from "../keybindings";
import { CommandDialog, CommandDialogPopup } from "./ui/command";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { ComposerHandleContext, useComposerHandleContext } from "../composerHandleContext";
import type { ChatComposerHandle } from "./chat/ChatComposer";
import {
  isPickableProjectMember,
  pickableProjectGroups,
} from "@t3tools/client-runtime/state/project-grouping";
import { buildSidebarProjectPickerEntries } from "../sidebarProjectGrouping";
import { threadRecentUse } from "@t3tools/shared/paletteSearch";

const EMPTY_BROWSE_ENTRIES: FilesystemBrowseResult["entries"] = [];
const ADD_PROJECT_ENTRY_GROUP = "add-project";
const NEW_THREAD_IN_GROUP = "projects";
const latestProjectOpen = new Map<DraftId | null, symbol>();

/** The submenu an open intent starts in; its groups resolve while rendering. */
function openIntentView(intent: CommandPaletteOpenIntent | null): CommandPaletteView | null {
  switch (intent?.kind) {
    case "add-project":
      return {
        groups: [{ value: ADD_PROJECT_ENTRY_GROUP, label: "", items: [] }],
      };
    case "new-thread-in":
      return {
        groups: [{ value: NEW_THREAD_IN_GROUP, label: "", items: [] }],
      };
    case "change-theme":
      return {
        groups: [{ value: "themes", label: "", items: [] }],
      };
    case "search":
    case "change-workspace-folder":
    case undefined:
      return null;
  }
}

const NEW_THREAD_NO_PROJECT_VALUE = "new-thread-in:no-project";

export function CommandPalette({ children }: { children: ReactNode }) {
  useCommandPaletteMount();
  const state = useCommandPaletteStore();
  const setOpen = (open: boolean) => dispatchCommandPalette({ _tag: "SetOpen", open });
  const openChildSearch = (mode: "files" | "content", context: CommandPaletteReturnContext) =>
    dispatchCommandPalette({ _tag: "OpenChildSearch", mode, context });
  const composerHandleRef = useRef<ChatComposerHandle | null>(null);
  const [hasOpened, setHasOpened] = useState(false);

  return (
    <ComposerHandleContext value={composerHandleRef}>
      <ThreadContextDragGhost />
      <CommandDialog
        open={state.open}
        onOpenChange={(open, eventDetails) => {
          // Held Escape emits repeat keydowns; only a fresh press should step back or close.
          if (!open && eventDetails.reason === "escape-key" && eventDetails.event.repeat) {
            eventDetails.cancel();
            return;
          }
          if (!open && eventDetails.reason === "escape-key" && state.mode !== "command") {
            eventDetails.cancel();
            dispatchCommandPalette({ _tag: "BackToCommand" });
            return;
          }
          setOpen(open);
        }}
        onOpenChangeComplete={setHasOpened}
      >
        {/* Turning the workspace inert restyles every element in it, so that waits until the
            palette is on screen. The dialog itself holds focus from the start. */}
        <div className="contents" inert={state.open && hasOpened}>
          {children}
        </div>
        <CommandPaletteDialog
          mode={state.mode}
          session={state.session}
          openIntent={state.openIntent}
          setOpen={setOpen}
          openChildSearch={openChildSearch}
          initialContext={state.restoredSearch}
        />
      </CommandDialog>
    </ComposerHandleContext>
  );
}

function CommandPalettePopupMountMarker() {
  useCommandPalettePopupMount();
  return null;
}

function CommandPaletteDialog(props: {
  readonly mode: SearchOverlayMode;
  readonly session: number;
  readonly openIntent: CommandPaletteOpenIntent | null;
  readonly setOpen: (open: boolean) => void;
  readonly openChildSearch: (
    mode: "files" | "content",
    context: CommandPaletteReturnContext,
  ) => void;
  readonly initialContext: CommandPaletteReturnContext | undefined;
}) {
  const gt = useGT();
  const composerHandleRef = useComposerHandleContext();
  const isCoarsePointer = useMediaQuery({ pointer: "coarse" });
  const picksFromList =
    props.mode === "command" &&
    props.openIntent !== null &&
    props.openIntent.kind !== "search" &&
    props.openIntent.kind !== "change-workspace-folder";

  return (
    <CommandDialogPopup
      inputFocus={!isCoarsePointer || !picksFromList}
      aria-label={
        props.mode === "files"
          ? gt`File picker`
          : props.mode === "content"
            ? gt`Search project contents`
            : gt`Command palette`
      }
      className={cn("overflow-hidden", props.mode === "content" && "sm:h-128")}
      data-command-palette="true"
      data-palette-mode={props.mode}
      data-testid="command-palette"
      finalFocus={() => {
        if (restoreWorkspaceFocusFromPalette()) return false;
        const returnFocus = getCommandPaletteReturnFocus();
        if (returnFocus === false) return false;
        const composer = composerHandleRef?.current;
        // Behind the Settings modal the composer is inert and cannot take focus.
        if (!composer || document.querySelector("[data-app-modal]")) return returnFocus;
        composer.focusAtEnd();
        return false;
      }}
      onBackdropPointerDown={() => {
        props.setOpen(false);
      }}
    >
      <CommandPalettePopupMountMarker />
      {props.mode === "files" ? (
        <ProjectFilePicker setOpen={props.setOpen} />
      ) : props.mode === "content" ? (
        <ProjectContentSearchDialog onOpenChange={props.setOpen} />
      ) : (
        <OpenCommandPaletteDialog
          key={props.session}
          openIntent={props.openIntent}
          setOpen={props.setOpen}
          openChildSearch={props.openChildSearch}
          initialContext={props.initialContext}
        />
      )}
    </CommandDialogPopup>
  );
}

function OpenCommandPaletteDialog(props: {
  readonly openIntent: CommandPaletteOpenIntent | null;
  readonly setOpen: (open: boolean) => void;
  readonly openChildSearch: (
    mode: "files" | "content",
    context: CommandPaletteReturnContext,
  ) => void;
  readonly initialContext: CommandPaletteReturnContext | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const router = useRouter();
  const someoneWaits = useAtomValue(waitingThreadCountAtom, (count) => count > 0);
  const navigate = useNavigate();
  const tasksTarget = useTasksEntryTarget();
  const { openChildSearch, setOpen } = props;
  const isCoarsePointer = useMediaQuery({ pointer: "coarse" });
  const { environments } = useEnvironments();
  const setEnvironmentPinned = useSetEnvironmentPinned();
  const [workspaceFolder] = useState(() =>
    props.openIntent?.kind === "change-workspace-folder" ? props.openIntent.target : null,
  );
  // Keyed by palette session: the intent and restored search only seed this
  // mount, and closing must not change what the closing palette shows.
  const [initialSearch] = useState(() => {
    if (props.initialContext) return props.initialContext;
    if (props.openIntent?.kind === "search") {
      return { query: props.openIntent.query };
    }
    if (workspaceFolder !== null) {
      const owner = environments.find(
        (environment) => environment.environmentId === workspaceFolder.thread.environmentId,
      );
      const path = getAddProjectInitialQuery(owner?.serverConfig?.settings.addProjectBaseDirectory);
      return {
        query: isExplicitRelativeProjectPath(path) ? "~/" : path,
      };
    }
    return { query: "" };
  });
  const [searchState, dispatchSearch] = useReducer(reduceCommandPaletteSearchState, null, () => {
    const view = props.initialContext ? null : openIntentView(props.openIntent);
    return view
      ? { query: "", views: [{ view, parentQuery: "" }] }
      : createCommandPaletteSearchState(initialSearch.query);
  });
  const { query, views: viewStack } = searchState;
  const viewGeneration = useRef(0);
  const setQuery = (query: string) => dispatchSearch({ type: "query", query });
  const deferredQuery = useDeferredValue(query);
  const isActionsOnly = deferredQuery.startsWith(">");
  const [highlightedItemValue, setHighlightedItemValue] = useState<string | null>(null);
  const [interactedSearchQuery, setInteractedSearchQuery] = useState<string | null>(null);
  const resultListRef = useRef<LegendListRef | null>(null);
  // A pushed view drops the typed highlight until the user moves it again.
  const highlightClearedRef = useRef(viewStack.length > 0);
  // Entering or leaving browse mode remounts the input; carry the caret across it.
  const remountSelectionRef = useRef<PendingInputSelection | null>(null);
  function clearTypedHighlight(): void {
    highlightClearedRef.current = true;
    setHighlightedItemValue(null);
  }
  const clientSettings = useClientSettings(selectCommandPaletteClientSettings);
  const moveWorkspace = useAtomCommand(projectEnvironment.moveThreadWorkspace, {
    reportFailure: false,
  });
  const [workspaceFolderPending, setWorkspaceFolderPending] = useState(false);
  const [workspaceFolderError, setWorkspaceFolderError] = useState<string | null>(null);
  const workspaceFolderSubmitting = useRef(false);
  const createProject = useAtomCommand(projectEnvironment.create, {
    reportFailure: false,
  });
  const updateProject = useOrchestrationCommand(projectEnvironment.update, {
    label: "project unarchive",
  });
  const { scratchEnvironmentId, scratchWorkspaceRootFor, startScratchThread } = useScratchProject();
  const loadBrowsePath = useAtomQueryRunner(filesystemEnvironment.browse, {
    reportFailure: false,
    reportDefect: false,
  });
  const stopThreadSession = useAtomCommand(threadEnvironment.stopSession, {
    reportFailure: false,
  });
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const settingsSearchItems = useCommandPaletteSettingsItems(deferredQuery.trim().length > 0);
  const { activeDraftThread, activeThread, defaultProjectRef, handleNewThread } =
    useHandleNewThread();
  const projects = useProjects();
  const referenceThreadRef = activeThread
    ? scopeThreadRef(activeThread.environmentId, activeThread.id)
    : null;
  const activeThreadReferenceCopyTarget =
    referenceThreadRef === null
      ? null
      : threadChipCopyTarget(
          referenceThreadRef,
          activeThread?.title ?? "",
          window.location.origin,
          messages,
        );
  const copyActiveThreadReference = async () => {
    if (activeThreadReferenceCopyTarget === null) return;
    await copyThreadReference(activeThreadReferenceCopyTarget);
  };
  // Exclude subagents, delegated tasks, side chats, workflow steps, and departed copies so opening a project lands on a top-level thread.
  const threads = filterSearchableThreads(useVisibleThreadShells());
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const activeThreadRefForSubagents = activeThread
    ? scopeThreadRef(activeThread.environmentId, activeThread.id)
    : null;
  const activeThreadProjection =
    useQuietThreadProjection(activeThreadRefForSubagents)?.projection ?? null;
  const activeDescendantSubagentShells = useDescendantSubagentShells(activeThreadRefForSubagents);
  const { changeThemeItem, changeAppearanceItem, themeEditorItem } = useCommandPaletteThemeItems();
  const currentView = viewStack.at(-1)?.view ?? null;
  const threadSearchQuery = currentView === null && !isActionsOnly ? deferredQuery : "";
  const [previousThreadSearchQuery, setPreviousThreadSearchQuery] = useState(threadSearchQuery);
  if (previousThreadSearchQuery !== threadSearchQuery) {
    setPreviousThreadSearchQuery(threadSearchQuery);
    if (interactedSearchQuery !== null) {
      setInteractedSearchQuery(null);
    }
  }
  const [browseGeneration, setBrowseGeneration] = useState(0);
  const [browseNavigation] = useState(createBrowseNavigationCoordinator);
  const [addProjectEnvironmentId, setAddProjectEnvironmentId] = useState<EnvironmentId | null>(
    null,
  );
  const [newProjectFlow, setNewProjectFlow] = useState<{
    readonly environmentId: EnvironmentId;
    readonly sourcesEnvironmentId: EnvironmentId | null;
  } | null>(null);
  const [isCreatingNewProject, setIsCreatingNewProject] = useState(false);
  // State lags a render behind, so a repeated Enter could start a second create.
  const newProjectSubmittingRef = useRef(false);
  // "Add project" from a draft's project picker picks the new project for that draft.
  const [addProjectDraftId] = useState(() =>
    props.openIntent?.kind === "add-project" ? (props.openIntent.draftId ?? null) : null,
  );
  const captureProjectOpen = () => {
    const draftId = addProjectDraftId;
    const request = Symbol();
    latestProjectOpen.set(draftId, request);
    let draftProjectChanged = false;
    const assignment =
      draftId === null ? null : useComposerDraftStore.getState().getDraftSession(draftId);
    // A draft can move away and back before this project is ready.
    const unsubscribe =
      draftId === null
        ? undefined
        : useComposerDraftStore.subscribe((state) => {
            const draft = state.getDraftSession(draftId);
            draftProjectChanged ||=
              draft?.environmentId !== assignment?.environmentId ||
              draft?.projectId !== assignment?.projectId;
          });
    return {
      pathname: router.latestLocation.pathname,
      claim: () => {
        latestProjectOpen.set(draftId, request);
      },
      isCurrent: () => !draftProjectChanged && latestProjectOpen.get(draftId) === request,
      [Symbol.dispose]: () => {
        unsubscribe?.();
        if (latestProjectOpen.get(draftId) === request) {
          latestProjectOpen.delete(draftId);
        }
      },
    };
  };
  const moveDraftToAddedProject = async (
    project: EnvironmentProject,
    pathnameAtSubmit: string,
  ): Promise<boolean> => {
    if (addProjectDraftId === null || !moveDraftToProject(addProjectDraftId, project)) {
      return false;
    }
    if (router.latestLocation.pathname === pathnameAtSubmit) {
      await navigate({ to: "/draft/$draftId", params: { draftId: addProjectDraftId } });
    }
    return true;
  };
  const openProjectNewThread = (projectRef: ScopedProjectRef) => {
    const group =
      addProjectDraftId === null
        ? undefined
        : useComposerDraftStore.getState().getDraftSession(addProjectDraftId)?.group;
    return group ? handleNewThread(projectRef, { group }) : handleNewThread(projectRef);
  };
  const openSyncedProject = async (
    projectRef: ScopedProjectRef,
    project: EnvironmentProject | null,
    projectOpen: ReturnType<typeof captureProjectOpen>,
  ): Promise<void> => {
    if (!projectOpen.isCurrent()) return;
    if (project !== null && (await moveDraftToAddedProject(project, projectOpen.pathname))) return;
    if (router.latestLocation.pathname === projectOpen.pathname) {
      await openProjectNewThread(projectRef);
    }
  };
  const openAddedProject = async (
    projectRef: ScopedProjectRef,
    created: Project,
    projectOpen: ReturnType<typeof captureProjectOpen>,
  ): Promise<void> => {
    // Project defaults read the synced record, but a lagging shell must not strand the draft.
    const project =
      addProjectDraftId === null
        ? null
        : ((await waitForProject(projectRef, 3_000).catch(() => null)) ?? {
            ...created,
            environmentId: projectRef.environmentId,
          });
    await openSyncedProject(projectRef, project, projectOpen);
  };
  const createNewProject = useNewProject();
  const { environmentLabelById, projectEnvironmentLocationById } = useEnvironmentLookups();
  const projectGroups = useSortedProjectGroups(environmentLabelById);
  const contextualProjectRef = resolveThreadActionProjectRef({
    activeDraftThread,
    activeThread: activeThread ?? undefined,
    defaultProjectRef,
    handleNewThread,
  });
  const projectPickerEntries = buildSidebarProjectPickerEntries({
    groups: pickableProjectGroups(projectGroups),
    preferredProjectRef: contextualProjectRef,
  });
  const pickerProjects = projectPickerEntries.map(({ group, targetProject }) => ({
    ...targetProject,
    displayName: group.displayName,
  }));
  const projectGroupByTargetKey = new Map(
    projectPickerEntries.map(({ group, targetProject }) => [
      `${targetProject.environmentId}:${targetProject.id}`,
      group,
    ]),
  );
  const { canPinProjectGroup, toggleProjectGroupPin } = useProjectPin();
  // A row's target record can change when another machine's copy loads, so the kept
  // order follows the project group instead.
  const rowOrderKey = (prefix: string) => (item: CommandPaletteActionItem) =>
    projectGroupByTargetKey.get(item.value.slice(prefix.length + 1))?.projectKey ?? item.value;
  const projectPin = (project: CommandPaletteProject) => {
    const group = projectGroupByTargetKey.get(`${project.environmentId}:${project.id}`);
    return group && canPinProjectGroup(group)
      ? {
          name: group.displayName,
          pinned: group.pinned,
          toggle: () => toggleProjectGroupPin(group),
        }
      : null;
  };

  const compareAddProjectEnvironmentBaseOrder = (
    left: AddProjectEnvironmentOption,
    right: AddProjectEnvironmentOption,
  ) => {
    if (left.isPrimary !== right.isPrimary) {
      return left.isPrimary ? -1 : 1;
    }
    return (
      left.label.localeCompare(right.label) ||
      String(left.environmentId).localeCompare(String(right.environmentId))
    );
  };
  const environmentsAllowingProjects = useEnvironmentsWithScope(
    environments,
    AuthOrchestrationOperateScope,
  );
  const addProjectEnvironmentOptions = (() => {
    const options = environments
      .filter((environment) => canCreateProjectInEnvironment(environment.connection.phase))
      .map((environment): AddProjectEnvironmentOption => {
        const isPrimary = environment.entry.target._tag === "PrimaryConnectionTarget";
        return {
          environmentId: environment.environmentId,
          label: resolveEnvironmentOptionLabel(
            {
              isPrimary,
              environmentId: environment.environmentId,
              runtimeLabel: environment.label,
            },
            messages,
          ),
          isPrimary,
          pinned: environment.pinned,
          machine: resolveEnvironmentMachineKind(environment.serverConfig),
          isConnected: canCreateProjectInEnvironment(environment.connection.phase),
          allowsProjects: environmentsAllowingProjects.has(environment.environmentId),
          status: connectionStatusText(environment.connection, messages),
        };
      });

    options.sort((left, right) => {
      const leftPinned = left.pinned === true;
      const rightPinned = right.pinned === true;
      if (leftPinned !== rightPinned) {
        return leftPinned ? -1 : 1;
      }
      return compareAddProjectEnvironmentBaseOrder(left, right);
    });

    return options;
  })();
  const connectedAddProjectOptions = addProjectEnvironmentOptions
    .filter((option) => option.isConnected)
    .toSorted(compareAddProjectEnvironmentBaseOrder);
  const defaultAddProjectEnvironmentId =
    (
      connectedAddProjectOptions.find((option) => option.allowsProjects) ??
      connectedAddProjectOptions[0]
    )?.environmentId ?? null;
  const browseEnvironmentId =
    workspaceFolder?.thread.environmentId ??
    addProjectEnvironmentId ??
    defaultAddProjectEnvironmentId;
  const canCreateProject = useEnvironmentScope(browseEnvironmentId, AuthOrchestrationOperateScope);
  const browseEnvironment =
    environments.find((environment) => environment.environmentId === browseEnvironmentId) ?? null;
  const browseEnvironmentPlatform = getEnvironmentBrowsePlatform(
    browseEnvironment?.serverConfig?.environment.platform.os,
  );
  const canBrowsePaths = browseEnvironmentId !== null && newProjectFlow === null;
  const browsePath = getFilesystemBrowsePath(query, browseEnvironmentPlatform, canBrowsePaths);
  const isBrowsing = browsePath.isBrowsing;
  const paletteMode = getCommandPaletteMode({ currentView, isBrowsing });
  const getAddProjectInitialQueryForEnvironment = (environmentId: EnvironmentId | null): string => {
    const environment = environments.find((candidate) => candidate.environmentId === environmentId);
    return getAddProjectInitialQuery(environment?.serverConfig?.settings.addProjectBaseDirectory);
  };

  const { projectByKey } = useProjectLookups();

  const canOperateActiveThread = useEnvironmentScope(
    activeThread?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const activeThreadKey = activeThread
    ? scopedThreadKey(scopeThreadRef(activeThread.environmentId, activeThread.id))
    : null;
  const supportsThreadFind =
    environments.find((environment) => environment.environmentId === activeThread?.environmentId)
      ?.serverConfig?.threadFind === true;
  const currentProjectEnvironmentId =
    activeThread?.environmentId ?? activeDraftThread?.environmentId ?? null;
  const currentProjectId = activeThread?.projectId ?? activeDraftThread?.projectId ?? null;
  const scratchTargetEnvironmentId = scratchEnvironmentId(currentProjectEnvironmentId);
  const currentProject = resolveCommandPaletteProject(
    projectByKey,
    currentProjectEnvironmentId,
    currentProjectId,
  );
  const currentProjectCwd = currentProject?.workspaceRoot ?? null;
  const currentThreadActionItems = useCommandPaletteThreadActions({
    threadRef: activeThread ? scopeThreadRef(activeThread.environmentId, activeThread.id) : null,
    projectCwd: currentProjectCwd,
  });
  const currentProjectCwdForBrowse =
    workspaceFolder === null &&
    browseEnvironmentId &&
    currentProjectEnvironmentId === browseEnvironmentId
      ? currentProjectCwd
      : null;
  const getBrowseCwdForEnvironment = (environmentId: EnvironmentId | null): string | null =>
    environmentId && currentProjectEnvironmentId === environmentId ? currentProjectCwd : null;
  const relativePathNeedsActiveProject =
    isExplicitRelativeProjectPath(query.trim()) && currentProjectCwdForBrowse === null;
  const browseAccess = useFilesystemReadAccess(browseEnvironmentId, messages);
  const hasBrowseTarget =
    isBrowsing &&
    browsePath.directoryPath.length > 0 &&
    browseEnvironmentId !== null &&
    !relativePathNeedsActiveProject;
  const browseQuery = useEnvironmentQuery(
    browseAccess.canReadFiles && hasBrowseTarget
      ? filesystemEnvironment.browse({
          environmentId: browseEnvironmentId,
          input: {
            partialPath: browsePath.directoryPath,
            ...(currentProjectCwdForBrowse ? { cwd: currentProjectCwdForBrowse } : {}),
          },
        })
      : null,
  );
  const browseResult = browseQuery.data;
  const isBrowsePending = hasBrowseTarget && (browseAccess.isPending || browseQuery.isPending);
  const browseAccessError =
    hasBrowseTarget && !browseAccess.isPending && !browseAccess.canReadFiles
      ? (browseAccess.error ?? gt`This connection cannot browse folders on this workstation.`)
      : null;
  const browseEntries = browseResult?.entries ?? EMPTY_BROWSE_ENTRIES;
  const { visibleEntries: visibleBrowseEntries, exactEntry: exactBrowseEntry } =
    filterFilesystemBrowseEntries(browseEntries, browsePath.filterQuery);

  const prefetchBrowsePath = async (
    partialPath: string,
    environmentId: EnvironmentId | null = browseEnvironmentId,
    cwd: string | null = currentProjectCwdForBrowse,
  ): Promise<void> => {
    if (!environmentId) {
      return;
    }
    const environment = environments.find((candidate) => candidate.environmentId === environmentId);
    if (
      !readEnvironmentScope(environmentId, AuthFilesystemReadScope) ||
      !canPreloadBrowsePath(environment?.connection.phase)
    ) {
      return;
    }

    await loadBrowsePath({
      environmentId,
      input: {
        partialPath,
        ...(cwd ? { cwd } : {}),
      },
    });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- invalidates the browse navigation coordinator when the palette session unmounts
  useEffect(
    () => () => {
      browseNavigation.invalidate();
    },
    [browseNavigation],
  );

  const openProjectFromSearch = async (project: (typeof projects)[number]) => {
    const group = projectGroupByTargetKey.get(`${project.environmentId}:${project.id}`);
    const groupedProjectKeys = group
      ? new Set(
          group.memberProjectRefs.map(
            (projectRef) => `${projectRef.environmentId}:${projectRef.projectId}`,
          ),
        )
      : null;
    const now = new Date().toISOString();
    const openableThreads = threads.filter(
      (thread) => thread.settledOverride !== "settled" && !effectiveSnoozed(thread, { now }),
    );
    const latestThread = groupedProjectKeys
      ? (sortThreads(
          openableThreads.filter(
            (thread) =>
              thread.archivedAt === null &&
              groupedProjectKeys.has(`${thread.environmentId}:${thread.projectId}`),
          ),
          clientSettings.sidebarThreadSortOrder,
        )[0] ?? null)
      : getLatestThreadForProject(
          openableThreads.filter((thread) => thread.environmentId === project.environmentId),
          project.id,
          clientSettings.sidebarThreadSortOrder,
        );
    if (latestThread) {
      await navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(latestThread.environmentId, latestThread.id)),
      });
      return;
    }

    await handleNewThread(scopeProjectRef(project.environmentId, project.id));
  };

  // Pinning from a row keeps rows in place while the palette is open.
  const projectSearchItems = useOrderWhileOpen(
    buildProjectSearchItems(
      {
        projects: pickerProjects,
        projectGroupByTargetKey,
        locationByEnvironmentId: projectEnvironmentLocationById,
        runProject: openProjectFromSearch,
        pin: projectPin,
      },
      messages,
    ),
    rowOrderKey("project"),
    true,
  );

  const openingOrderThreadItems = useOrderWhileOpen(
    (() => {
      const isScratch = (project: CommandPaletteProject) =>
        isScratchProject(project, scratchWorkspaceRootFor(project.environmentId));
      const currentEntry =
        currentProjectId === null
          ? undefined
          : projectPickerEntries.find((entry) => entry.isPreferred);
      const projectItems = buildNewThreadInProjectItems(
        {
          projects: pickerProjects.filter((project) => !isScratch(project)),
          currentProjectKey: currentEntry
            ? `${currentEntry.targetProject.environmentId}:${currentEntry.targetProject.id}`
            : null,
          projectGroupByTargetKey,
          locationByEnvironmentId: projectEnvironmentLocationById,
          pin: projectPin,
          runProject: async (project) => {
            const group = projectGroupByTargetKey.get(`${project.environmentId}:${project.id}`);
            const contextualProjectIsEligible =
              contextualProjectRef !== null &&
              group?.memberProjects.some(
                (member) =>
                  member.environmentId === contextualProjectRef.environmentId &&
                  member.id === contextualProjectRef.projectId &&
                  isPickableProjectMember(member),
              );
            await handleNewThread(
              contextualProjectIsEligible
                ? contextualProjectRef
                : scopeProjectRef(project.environmentId, project.id),
            );
          },
        },
        messages,
      );
      if (scratchTargetEnvironmentId === null) return projectItems;

      const noProjectIndex = newThreadNoProjectIndex(
        projectPickerEntries.map(({ group, targetProject, isPreferred }) => ({
          isScratch: isScratchProject(
            targetProject,
            scratchWorkspaceRootFor(targetProject.environmentId),
          ),
          pinned: group.pinned,
          isPreferred,
        })),
      );
      return [
        ...projectItems.slice(0, noProjectIndex),
        {
          kind: "action" as const,
          value: NEW_THREAD_NO_PROJECT_VALUE,
          searchTerms: ["no project", "without project", "none"],
          title: gt`No project`,
          icon: <MessageSquareDashedIcon className={ITEM_ICON_CLASS} />,
          shortcutCommand: "chat.newWithoutProject" as const,
          run: () => startScratchThread(scratchTargetEnvironmentId),
        },
        ...projectItems.slice(noProjectIndex),
      ];
    })(),
    rowOrderKey("new-thread-in"),
    true,
  );
  // Root search suggestions copy these numbers; the picker renumbers its shown rows below.
  const projectJumpItems = new Map(
    enumerateCommandPaletteItems(
      openingOrderThreadItems.filter((item) => item.value !== NEW_THREAD_NO_PROJECT_VALUE),
    ).map((item) => [item.value, item] as const),
  );
  const projectThreadItems = openingOrderThreadItems.map(
    (item) => projectJumpItems.get(item.value) ?? item,
  );

  const {
    threadItems: allThreadItems,
    threadMessageItems,
    now: searchNow,
    isSearchPending: isThreadSearchPending,
    isSearchFailed: isThreadSearchFailed,
  } = useCommandPaletteThreadItems({
    activeThread: activeThread ?? null,
    threadSearchQuery,
    hasInteractedWithResults:
      threadSearchQuery.length > 0 && interactedSearchQuery === threadSearchQuery,
  });
  // Recent means used recently: written in or opened, whichever is later. The
  // open thread would always lead that list, so it is left out.
  const activeThreadValue = activeThread
    ? `thread:${activeThread.environmentId}:${activeThread.id}`
    : null;
  const recentThreadItems = allThreadItems
    .filter((item) => item.value !== activeThreadValue)
    .toSorted(
      (left, right) =>
        (right.threadSearch ? threadRecentUse(right.threadSearch) : 0) -
        (left.threadSearch ? threadRecentUse(left.threadSearch) : 0),
    )
    .slice(0, RECENT_THREAD_LIMIT);

  const pushPaletteView = useStableCallback((view: CommandPaletteView): void => {
    viewGeneration.current += 1;
    browseNavigation.invalidate();
    dispatchSearch({ type: "push", view });
    highlightClearedRef.current = true;
    setHighlightedItemValue(null);
  });

  const popView = useStableCallback((): void => {
    viewGeneration.current += 1;
    browseNavigation.invalidate();
    setNewProjectFlow(null);
    if (viewStack.length <= 1) {
      setAddProjectEnvironmentId(null);
    } else if (newProjectFlow?.sourcesEnvironmentId) {
      setAddProjectEnvironmentId(newProjectFlow.sourcesEnvironmentId);
    }
    dispatchSearch({ type: "back" });
    setHighlightedItemValue(null);
  });

  function handleQueryChange(nextQuery: string, source: EventTarget | null): void {
    browseNavigation.invalidate();
    clearTypedHighlight();
    const resolvedQuery = canBrowsePaths ? resolvePastedPath(query, nextQuery) : nextQuery;
    // A rewritten paste has no matching offsets, so its caret lands at the end.
    if (
      source instanceof HTMLInputElement &&
      resolvedQuery === nextQuery &&
      (canBrowsePaths && isFilesystemBrowseQuery(resolvedQuery, browseEnvironmentPlatform)) !==
        isBrowsing
    ) {
      remountSelectionRef.current = {
        value: resolvedQuery,
        start: source.selectionStart,
        end: source.selectionEnd,
        direction: source.selectionDirection,
      };
    }
    setQuery(resolvedQuery);
    if (nextQuery === "" && currentView?.initialQuery) {
      popView();
    }
  }

  const startAddProjectBrowse = async (environmentId: EnvironmentId): Promise<void> => {
    const initialQuery = getAddProjectInitialQueryForEnvironment(environmentId);
    const initialBrowsePath = getBrowseDirectoryPath(initialQuery);
    const browseCwd = getBrowseCwdForEnvironment(environmentId);
    const view: CommandPaletteView = {
      groups: [],
      initialQuery,
    };

    await browseNavigation.run(
      () =>
        initialBrowsePath.length > 0
          ? prefetchBrowsePath(initialBrowsePath, environmentId, browseCwd)
          : Promise.resolve(),
      () => {
        setAddProjectEnvironmentId(environmentId);
        pushPaletteView(view);
      },
    );
  };

  const newProjectsRootFor = (environmentId: EnvironmentId | null): string | null =>
    environments.find((environment) => environment.environmentId === environmentId)?.serverConfig
      ?.newProjectsRoot ?? null;

  const startNewProject = (
    environmentId: EnvironmentId,
    sourcesEnvironmentId: EnvironmentId | null,
  ): void => {
    setAddProjectEnvironmentId(environmentId);
    setNewProjectFlow({ environmentId, sourcesEnvironmentId });
    pushPaletteView({
      groups: [],
    });
  };

  const buildAddProjectSourceGroups = (
    environmentId: EnvironmentId,
  ): CommandPaletteView["groups"] => {
    const machine =
      addProjectEnvironmentOptions.length > 1 ? environmentLabelById.get(environmentId) : undefined;
    const sourceItems: Array<CommandPaletteActionItem | CommandPaletteSubmenuItem> = [
      {
        kind: "action",
        value: `action:add-project:${environmentId}:local`,
        searchTerms: ["local", "folder", "directory", "browse"],
        title: gt`Local folder`,
        description: gt`A folder on disk`,
        icon: <FolderPlusIcon className={ITEM_ICON_CLASS} />,
        keepOpen: true,
        run: async () => {
          await startAddProjectBrowse(environmentId);
        },
      },
    ];

    if (newProjectsRootFor(environmentId) !== null) {
      sourceItems.unshift({
        kind: "action",
        value: `action:add-project:${environmentId}:new`,
        searchTerms: ["new project", "create", "empty", "repository", "git init"],
        title: gt`New project`,
        description: gt`An empty Git repository`,
        icon: <FolderGit2Icon className={ITEM_ICON_CLASS} />,
        keepOpen: true,
        run: async () => {
          startNewProject(environmentId, environmentId);
        },
      });
    }

    return [
      {
        value: `sources:${environmentId}`,
        label: machine ? gt`Add project on ${{ machine }}` : gt`Add project`,
        items: sourceItems,
      },
    ];
  };

  const startAddProjectSourceSelection = (environmentId: EnvironmentId): void => {
    const environment = environments.find((candidate) => candidate.environmentId === environmentId);
    if (!canCreateProjectInEnvironment(environment?.connection.phase)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Workstation unavailable`,
          description: environment
            ? gt`${{ environment: environment.label }} is not connected.`
            : gt`The selected workstation is not connected.`,
        }),
      );
      return;
    }
    setAddProjectEnvironmentId(environmentId);
    pushPaletteView({
      groups: buildAddProjectSourceGroups(environmentId),
    });
  };

  const buildEnvironmentItem = (
    option: AddProjectEnvironmentOption,
    value: string,
    run: (environmentId: EnvironmentId) => void,
  ): CommandPaletteActionItem => ({
    kind: "action",
    value,
    searchTerms: [option.label, option.environmentId, option.isPrimary ? "this device" : ""],
    title: option.label,
    description: !option.isConnected
      ? option.status
      : !option.allowsProjects
        ? gt`This connection cannot add projects.`
        : option.isPrimary
          ? gt`This device`
          : undefined,
    disabled: !option.isConnected || !option.allowsProjects,
    icon: <EnvironmentMachineIcon kind={option.machine} className={ITEM_ICON_CLASS} />,
    pin: {
      name: option.label,
      pinned: option.pinned === true,
      toggle: () => setEnvironmentPinned(option.environmentId, !option.pinned),
    },
    keepOpen: true,
    run: async () => {
      run(option.environmentId);
    },
  });
  const orderedAddProjectEnvironmentOptions = useOrderWhileOpen(
    addProjectEnvironmentOptions,
    (option) => option.environmentId,
    true,
  );
  const addProjectEnvironmentItems = orderedAddProjectEnvironmentOptions.map((option) =>
    buildEnvironmentItem(
      option,
      `action:add-project:environment:${option.environmentId}`,
      startAddProjectSourceSelection,
    ),
  );
  const newProjectEnvironmentOptions = orderedAddProjectEnvironmentOptions.filter(
    (option) =>
      option.isConnected &&
      option.allowsProjects &&
      newProjectsRootFor(option.environmentId) !== null,
  );

  const addProjectEnvironmentGroups = [
    {
      value: "environments",
      label: gt`Add project on`,
      items: addProjectEnvironmentItems,
    },
  ];

  const openConnectionSettings = () => {
    setOpen(false);
    void navigate({ to: "/settings/connections" });
  };
  const addProjectEntry = resolveAddProjectEntry(
    addProjectEnvironmentOptions,
    defaultAddProjectEnvironmentId,
  );

  const openAddProjectFlow = () => {
    switch (addProjectEntry.kind) {
      case "connect-environment":
        openConnectionSettings();
        return;
      case "choose-environment":
        pushPaletteView({
          groups: addProjectEnvironmentGroups,
        });
        return;
      case "choose-source":
        startAddProjectSourceSelection(addProjectEntry.environmentId);
        return;
    }
  };

  // The view an "Add project" intent opens to follows the environments as they
  // connect, so it resolves here instead of being fixed when the palette opened.
  const addProjectEntryGroups = (): ReadonlyArray<CommandPaletteGroup> => {
    switch (addProjectEntry.kind) {
      case "connect-environment":
        return [
          {
            value: ADD_PROJECT_ENTRY_GROUP,
            label: gt`Add project`,
            items: [
              {
                kind: "action",
                value: "action:add-project:connect-environment",
                searchTerms: ["connect", "environment", "connection", "settings"],
                title: gt`Connect a workstation`,
                description: gt`None is connected`,
                icon: <SettingsIcon className={ITEM_ICON_CLASS} />,
                keepOpen: true,
                run: async () => {
                  openConnectionSettings();
                },
              },
            ],
          },
        ];
      case "choose-environment":
        return addProjectEnvironmentGroups;
      case "choose-source":
        return canCreateProject ? buildAddProjectSourceGroups(addProjectEntry.environmentId) : [];
    }
  };

  const openNewProjectFlow = () => {
    const defaultOption = newProjectEnvironmentOptions.toSorted(
      compareAddProjectEnvironmentBaseOrder,
    )[0];
    if (defaultOption) startNewProject(defaultOption.environmentId, null);
  };

  const startItems: Array<CommandPaletteActionItem | CommandPaletteSubmenuItem> = [];
  const actionItems: Array<CommandPaletteActionItem | CommandPaletteSubmenuItem> = [];

  const newThreadWithoutProjectItem: CommandPaletteActionItem | null =
    scratchTargetEnvironmentId === null
      ? null
      : {
          kind: "action",
          value: "action:new-thread-without-project",
          searchTerms: ["new thread", "no project", "without project", "none", "chat"],
          title: gt`New thread without a project`,
          icon: <MessageSquareDashedIcon className={ITEM_ICON_CLASS} />,
          shortcutCommand: "chat.newWithoutProject",
          run: () => startScratchThread(scratchTargetEnvironmentId),
        };
  // Without projects there is no "New thread in" list to lead here; without a current one,
  // this is the thread most like the open one.
  const startsWithoutProject = projects.length === 0 || currentProject?.isScratch === true;
  if (startsWithoutProject && newThreadWithoutProjectItem) {
    startItems.push(newThreadWithoutProjectItem);
  }

  if (projects.length > 0) {
    const activeEntry = projectPickerEntries.find((entry) => entry.isPreferred);
    const activeProjectTitle = activeEntry?.group.displayName ?? currentProject?.title ?? null;
    // Rows of their own in the root list, so a root search doesn't find them here again.
    const rootValues = [NEW_THREAD_NO_PROJECT_VALUE];

    if (activeProjectTitle && !currentProject?.isScratch) {
      if (activeEntry) rootValues.push(newThreadInValue(activeEntry.targetProject));
      startItems.push({
        kind: "action",
        value: "action:new-thread",
        searchTerms: ["new thread", "chat", "create", "draft"],
        title: gt`New thread in ${{ project: activeProjectTitle }}`,
        icon: <SquarePenIcon className={ITEM_ICON_CLASS} />,
        shortcutCommand: "chat.newLocal",
        run: async () => {
          await startNewThreadFromContext({
            activeDraftThread,
            activeThread: activeThread ?? undefined,
            defaultProjectRef,
            handleNewThread,
          });
        },
      });
    }

    startItems.push({
      kind: "submenu",
      value: "action:new-thread-in",
      searchTerms: ["new thread", "project", "pick", "choose", "select"],
      title: gt`New thread in…`,
      icon: <SquarePenIcon className={ITEM_ICON_CLASS} />,
      groups: [
        {
          value: NEW_THREAD_IN_GROUP,
          label: gt`New thread in`,
          items: projectThreadItems.filter((item) => !rootValues.includes(item.value)),
        },
      ],
    });
  }

  if (!startsWithoutProject && newThreadWithoutProjectItem) {
    actionItems.push(newThreadWithoutProjectItem);
  }

  if (someoneWaits) {
    actionItems.push({
      kind: "action",
      value: "action:your-turn",
      title: gt`Your turn`,
      searchTerms: ["inbox", "waiting", "approval", "approve", "answer", "question", "plan"],
      icon: <InboxIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: "inbox.toggle",
      run: async () => {
        toggleInbox();
      },
    });
    actionItems.push({
      kind: "action",
      value: "action:next-waiting-thread",
      title: gt`Open the next thread that needs you`,
      searchTerms: ["next", "waiting", "approval", "answer", "question", "plan", "needs you"],
      icon: <MessageCircleQuestionIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: "thread.nextWaiting",
      run: async () => {
        openNextWaitingThread(router);
      },
    });
  }

  if (activeThreadKey !== null && supportsThreadFind) {
    actionItems.push({
      kind: "action",
      value: "find-current-thread",
      title: gt`Find in current thread`,
      searchTerms: ["find", "search", "messages", "plans"],
      icon: <TextSearchIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: "chat.find",
      run: async () => {
        openThreadFind(activeThreadKey);
      },
    });
  }

  if (activeThreadReferenceCopyTarget !== null) {
    actionItems.push({
      kind: "action",
      value: "action:copy-thread-reference",
      searchTerms: ["copy", "thread", "thread id", "reference"],
      title: gt`Copy thread`,
      description: activeThreadReferenceCopyTarget.description,
      icon: <LinkIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: "thread.copyReference",
      run: copyActiveThreadReference,
    });
  }

  const hasSubagents =
    activeThread !== null &&
    activeThread !== undefined &&
    (activeThread.pendingBackgroundTasks.some((task) => task.kind === "subagent") ||
      (activeThread.runningSubagentCount ?? 0) > 0 ||
      hasAnyThreadSubagents({
        currentThreadId: activeThread.id,
        projection: activeThreadProjection,
        shells: activeDescendantSubagentShells,
      }));
  if (referenceThreadRef !== null && hasSubagents) {
    actionItems.push({
      kind: "action",
      value: "action:open-thread-subagents",
      searchTerms: ["subagents", "agents", "lineage", "delegated", "children", "panel"],
      title: gt`Show subagents`,
      icon: <BotIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        useRightPanelStore.getState().open(referenceThreadRef, "subagents");
      },
    });
  }

  if (activeThread !== null && canOperateActiveThread) {
    const thread = activeThread;
    actionItems.push({
      kind: "action",
      value: "action:restart-agent-session",
      searchTerms: ["restart", "reset", "reload", "agent", "session", "skills", "plugins", "mcp"],
      title: gt`Restart agent`,
      icon: <RotateCcwIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        const { environmentId } = thread;
        if (thread.runtime !== null) {
          const stopped = await stopThreadSession({
            environmentId,
            input: { threadId: thread.id },
          });
          if (stopped._tag === "Failure") throw squashAtomCommandFailure(stopped);
        }
        toastManager.add({
          type: "success",
          title: gt`The agent will restart`,
          description: gt`Your next message restarts the agent. This conversation is kept.`,
        });
        const project = projectByKey.get(`${environmentId}:${thread.projectId}`);
        if (!project) return;
        const refreshed = await refreshProviders({
          environmentId,
          input: {
            instanceId: thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId,
            cwd: thread.worktreePath ?? project.workspaceRoot,
            fresh: true,
          },
        });
        if (refreshed._tag === "Failure") throw squashAtomCommandFailure(refreshed);
      },
    });
  }

  actionItems.push(...currentThreadActionItems);

  actionItems.push({
    kind: "action",
    value: "action:open-file-picker",
    searchTerms: ["go to file", "open file", "file picker", "find file", "quick open"],
    title: gt`Go to file`,
    icon: <FileSearchIcon className={ITEM_ICON_CLASS} />,
    keepOpen: true,
    shortcutCommand: "filePicker.toggle",
    run: async () => {
      openChildSearch("files", { query });
    },
  });

  actionItems.push({
    kind: "action",
    value: "action:search-project-contents",
    searchTerms: ["search project", "find in files", "grep", "content search", "text search"],
    title: gt`Search project contents`,
    icon: <TextSearchIcon className={ITEM_ICON_CLASS} />,
    keepOpen: true,
    shortcutCommand: "projectSearch.toggle",
    run: async () => {
      openChildSearch("content", { query });
    },
  });

  if (newProjectEnvironmentOptions.length > 0) {
    actionItems.push({
      kind: "action",
      value: "action:new-project",
      searchTerms: ["new project", "create project", "empty", "repository", "repo", "git init"],
      title: gt`New project`,
      icon: <FolderGit2Icon className={ITEM_ICON_CLASS} />,
      keepOpen: true,
      run: async () => {
        openNewProjectFlow();
      },
    });
  }

  const addProjectAction: CommandPaletteActionItem = {
    kind: "action",
    value: "action:add-project",
    searchTerms: [
      "add project",
      "folder",
      "directory",
      "browse",
      "remote",
      "repository",
      "repo",
      "git",
      "url",
      "environment",
    ],
    title: gt`Add project`,
    icon: <FolderPlusIcon className={ITEM_ICON_CLASS} />,
    keepOpen: true,
    run: async () => {
      openAddProjectFlow();
    },
  };
  // With no workstation connected, it leads to connecting one.
  const addProjectItems =
    addProjectEnvironmentOptions.length === 0 ||
    addProjectEnvironmentOptions.some((option) => option.allowsProjects)
      ? [addProjectAction]
      : [];
  startItems.push(...addProjectItems);

  actionItems.push(changeThemeItem);
  actionItems.push(changeAppearanceItem);

  actionItems.push(themeEditorItem);

  actionItems.push({
    kind: "action",
    value: "action:usage",
    searchTerms: ["usage", "use", "tokens", "cost", "spend", "limits", "stats", "analytics"],
    title: gt`Open usage`,
    icon: <ChartNoAxesColumnIcon className={ITEM_ICON_CLASS} />,
    shortcutCommand: "usage.open",
    run: async () => {
      await navigate({ to: "/usage" });
    },
  });

  if (tasksTarget !== null) {
    actionItems.push({
      kind: "action",
      value: "action:tasks",
      searchTerms: ["tasks", "beads", "bd", "assign", "blocked", "waiting", "issues"],
      title: gt`Open tasks`,
      icon: <ListTodoIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        openTasksDialog(tasksTarget);
      },
    });
  }

  for (const direction of [1, -1] as const) {
    const title = direction === 1 ? gt`Focus next area` : gt`Focus previous area`;
    actionItems.push({
      kind: "action",
      value: `action:workspace-focus:${direction}`,
      title,
      searchTerms: [title, "workspace area", "accessibility", "navigation", "focus", "F6"],
      icon: <MonitorIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: direction === 1 ? "workspace.focusNext" : "workspace.focusPrevious",
      run: async () => {
        queueWorkspaceFocusFromPalette(direction);
      },
    });
  }

  actionItems.push({
    kind: "action",
    value: "action:settings",
    searchTerms: ["settings", "preferences", "configuration", "keybindings"],
    title: gt`Open settings`,
    icon: <SettingsIcon className={ITEM_ICON_CLASS} />,
    run: async () => {
      // Set, so that Settings does not keep the project page it may be showing.
      await navigate({ to: "/settings", search: { project: undefined } });
    },
  });

  // Every group, so an archived project's thread still opens its own settings.
  const currentProjectGroup =
    (contextualProjectRef
      ? projectGroups.find((group) =>
          group.memberProjectRefs.some(
            (ref) =>
              ref.environmentId === contextualProjectRef.environmentId &&
              ref.projectId === contextualProjectRef.projectId,
          ),
        )
      : null) ?? null;
  if (currentProjectGroup && canPinProjectGroup(currentProjectGroup)) {
    actionItems.push({
      kind: "action",
      value: "action:project-pin",
      searchTerms: ["pin", "unpin", "project", "favorite"],
      title: currentProjectGroup.pinned ? gt`Unpin project` : gt`Pin project`,
      description: currentProjectGroup.displayName,
      icon: currentProjectGroup.pinned ? (
        <PinOffIcon className={ITEM_ICON_CLASS} />
      ) : (
        <PinIcon className={ITEM_ICON_CLASS} />
      ),
      run: async () => toggleProjectGroupPin(currentProjectGroup),
    });
  }
  const contextualProjectGroup = currentProjectGroup ?? projectGroups[0] ?? null;
  if (contextualProjectGroup) {
    actionItems.push({
      kind: "action",
      value: "action:project-settings",
      searchTerms: [
        "project",
        "settings",
        "name",
        "icon",
        "scripts",
        "model",
        "workspace",
        "grouping",
        "checkout",
        "remove",
        "z3code.json",
      ],
      title: gt`Project settings`,
      description: contextualProjectGroup.displayName,
      icon: <FolderIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        await navigate({
          to: "/projects/$projectKey",
          params: { projectKey: contextualProjectGroup.projectKey },
        });
      },
    });
  }

  const rootGroups = buildRootGroups({ startItems, recentThreadItems, actionItems }, messages);
  const sourceSelectionViewValue =
    addProjectEnvironmentId === null ? null : `sources:${addProjectEnvironmentId}`;
  const activeGroups =
    addProjectEnvironmentId !== null &&
    currentView !== null &&
    currentView.groups[0]?.value === sourceSelectionViewValue
      ? buildAddProjectSourceGroups(addProjectEnvironmentId)
      : currentView?.groups[0]?.value === ADD_PROJECT_ENTRY_GROUP
        ? addProjectEntryGroups()
        : currentView?.groups[0]?.value === "environments"
          ? addProjectEnvironmentGroups
          : currentView?.groups[0]?.value === NEW_THREAD_IN_GROUP
            ? [
                {
                  value: NEW_THREAD_IN_GROUP,
                  label: gt`New thread in`,
                  // Every project archived and no "No project" home leaves only adding one.
                  items: projectThreadItems.length > 0 ? projectThreadItems : addProjectItems,
                },
              ]
            : currentView?.groups[0]?.value === "themes"
              ? changeThemeItem.groups
              : currentView?.groups[0]?.value === "appearance"
                ? changeAppearanceItem.groups
                : (currentView?.groups ?? rootGroups);

  const searchedGroups = filterCommandPaletteGroups(
    {
      activeGroups,
      query: deferredQuery,
      isInSubmenu: currentView !== null,
      ...(deferredQuery.trim().length > 0
        ? {
            allOptions: {
              rootGroups,
              nestedItems: buildNestedSearchItems(
                [...startItems, ...actionItems],
                deferredQuery,
                messages,
              ),
            },
          }
        : {}),
      projectSearchItems: projectSearchItems,
      settingsSearchItems,
      threadSearchItems: allThreadItems,
      threadMessageItems,
      now: searchNow,
    },
    messages,
  );
  // Jump shortcuts number the project rows as shown, so a pin cannot move a number to another row.
  const filteredGroups = searchedGroups.map((group) => {
    if (group.value !== NEW_THREAD_IN_GROUP) return group;
    const jumpItems = new Map(
      enumerateCommandPaletteItems(
        group.items.filter(
          (item): item is CommandPaletteActionItem =>
            item.kind === "action" &&
            item.value !== NEW_THREAD_NO_PROJECT_VALUE &&
            item.value !== addProjectAction.value,
        ),
      ).map((item) => [item.value, item] as const),
    );
    return { ...group, items: group.items.map((item) => jumpItems.get(item.value) ?? item) };
  });

  function captureProjectViewCurrent(): () => boolean {
    const palette = useCommandPaletteStore.getState();
    const view = viewGeneration.current;
    return () => useCommandPaletteStore.getState() === palette && viewGeneration.current === view;
  }

  function captureProjectViewClose(): () => void {
    const isCurrent = captureProjectViewCurrent();
    return () => {
      if (isCurrent()) setOpen(false);
    };
  }

  type AddProjectInput = {
    readonly environmentId: EnvironmentId;
    readonly rawCwd: string;
    readonly platform: string;
    readonly currentProjectCwd: string | null;
  };
  type AddProjectSubmission = {
    readonly isCurrentView: () => boolean;
    claimOpen: () => void;
  };
  // Submitting a folder whose add is still pending reuses that add; a second create
  // would fail on the claimed folder and supersede the add that succeeds.
  const addProjectSubmission = useRef<AddProjectSubmission | null>(null);
  const pendingAddProjects = useRef(new Map<string, AddProjectSubmission>());
  const handleAddProjectForEnvironment = async (
    input: AddProjectInput,
    closeProjectView = captureProjectViewClose(),
  ) => {
    const key = `${input.environmentId}\0${resolveProjectPathForDispatch(
      input.rawCwd,
      input.currentProjectCwd,
      input.platform,
    )}`;
    const pending = pendingAddProjects.current.get(key);
    if (pending?.isCurrentView()) {
      addProjectSubmission.current = pending;
      pending.claimOpen();
      return;
    }
    const submission: AddProjectSubmission = {
      isCurrentView: captureProjectViewCurrent(),
      claimOpen: () => {},
    };
    pendingAddProjects.current.set(key, submission);
    addProjectSubmission.current = submission;
    const isLatest = () => addProjectSubmission.current === submission;
    try {
      await addProjectForEnvironment(
        input,
        () => {
          if (isLatest()) closeProjectView();
        },
        (claimOpen) => {
          submission.claimOpen = claimOpen;
        },
      );
    } finally {
      if (pendingAddProjects.current.get(key) === submission) {
        pendingAddProjects.current.delete(key);
      }
      if (isLatest()) addProjectSubmission.current = null;
    }
  };
  const addProjectForEnvironment = async (
    input: AddProjectInput,
    closeProjectView: () => void,
    onProjectOpen: (claim: () => void) => void,
  ) => {
    const environment = environments.find(
      (candidate) => candidate.environmentId === input.environmentId,
    );
    if (!canCreateProjectInEnvironment(environment?.connection.phase)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Workstation unavailable`,
          description: environment
            ? gt`${{ environment: environment.label }} is not connected.`
            : gt`The selected workstation is not connected.`,
        }),
      );
      return;
    }
    const rawCwd = input.rawCwd;

    if (isUnsupportedWindowsProjectPath(rawCwd.trim(), input.platform)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't add project`,
          description: gt`Windows-style paths are only supported on Windows.`,
        }),
      );
      return;
    }

    if (isExplicitRelativeProjectPath(rawCwd.trim()) && !input.currentProjectCwd) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't add project`,
          description: gt`Relative paths need an open project.`,
        }),
      );
      return;
    }

    const cwd = resolveProjectPathForDispatch(rawCwd, input.currentProjectCwd, input.platform);
    if (cwd.length === 0) return;

    const existing = findProjectByPath(
      projects.filter((project) => project.environmentId === input.environmentId),
      cwd,
    );
    if (existing) {
      // Adding an archived project's folder again brings the project back.
      if (existing.archivedAt != null) {
        void updateProject({
          environmentId: existing.environmentId,
          input: { projectId: existing.id, archived: false },
        }).then((result) => reportProjectFailure(gt`Couldn't unarchive project`, result));
      }
      if (await moveDraftToAddedProject(existing, router.latestLocation.pathname)) {
        closeProjectView();
        return;
      }
      const latestThread = getLatestThreadForProject(
        threads.filter((thread) => thread.environmentId === existing.environmentId),
        existing.id,
        clientSettings.sidebarThreadSortOrder,
      );
      if (latestThread && latestThread.settledOverride !== "settled") {
        await navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(
            scopeThreadRef(latestThread.environmentId, latestThread.id),
          ),
        });
      } else {
        const navigationResult = await settlePromise(() =>
          openProjectNewThread(scopeProjectRef(existing.environmentId, existing.id)),
        );
        if (navigationResult._tag === "Failure") {
          const error = squashAtomCommandFailure(navigationResult);
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt`Couldn't open project`,
              description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
            }),
          );
          return;
        }
      }
      closeProjectView();
      return;
    }

    if (!readEnvironmentScope(input.environmentId, AuthOrchestrationOperateScope)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Cannot add project`,
          description: gt`This connection cannot add projects.`,
        }),
      );
      return;
    }
    using projectOpen = captureProjectOpen();
    onProjectOpen(projectOpen.claim);
    const projectId = newProjectId();
    const createResult = await createProject({
      environmentId: input.environmentId,
      input: {
        projectId,
        title: inferProjectTitleFromPath(cwd),
        workspaceRoot: cwd,
        createWorkspaceRootIfMissing: true,
        defaultModelSelection: null,
      },
    });
    if (createResult._tag === "Failure") {
      if (!isAtomCommandInterrupted(createResult)) {
        const error = squashAtomCommandFailure(createResult);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Couldn't add project`,
            description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
          }),
        );
      }
      return;
    }

    const navigationResult = await settlePromise(() =>
      openAddedProject(
        scopeProjectRef(input.environmentId, projectId),
        createResult.value,
        projectOpen,
      ),
    );
    if (navigationResult._tag === "Failure") {
      const error = squashAtomCommandFailure(navigationResult);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't add project`,
          description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
        }),
      );
      return;
    }
    closeProjectView();
  };

  const submitBrowseFolder = async (rawCwd: string, closeProjectView?: () => void) => {
    if (!browseEnvironmentId) return;
    if (workspaceFolder !== null) {
      if (workspaceFolderSubmitting.current || !rawCwd.trim()) return;
      const path = resolveProjectPathForDispatch(
        rawCwd,
        currentProjectCwdForBrowse,
        browseEnvironmentPlatform,
      );
      if (path.length === 0) return;
      const close = closeProjectView ?? captureProjectViewClose();
      const isCurrent = captureProjectViewCurrent();
      workspaceFolderSubmitting.current = true;
      setWorkspaceFolderPending(true);
      setWorkspaceFolderError(null);
      const result = await moveWorkspace({
        environmentId: workspaceFolder.thread.environmentId,
        input: {
          threadId: workspaceFolder.thread.threadId,
          target: { type: workspaceFolder.mode, path },
        },
      });
      workspaceFolderSubmitting.current = false;
      setWorkspaceFolderPending(false);
      if (result._tag === "Failure") {
        const message =
          thrownErrorMessage(squashAtomCommandFailure(result), m) ??
          gt`Couldn't change the workspace.`;
        if (isCurrent()) {
          setWorkspaceFolderError(message);
        } else {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt`Couldn't change the workspace.`,
              description: message,
            }),
          );
        }
        return;
      }
      toastManager.add({
        type: "success",
        title:
          workspaceFolder.mode === "project-directory"
            ? gt`Project folder updated`
            : gt`Thread workspace updated`,
      });
      close();
      return;
    }
    await handleAddProjectForEnvironment(
      {
        environmentId: browseEnvironmentId,
        rawCwd,
        platform: browseEnvironmentPlatform,
        currentProjectCwd: currentProjectCwdForBrowse,
      },
      closeProjectView,
    );
  };

  const newProjectName = query.trim();
  const canSubmitNewProject =
    newProjectFlow !== null &&
    newProjectName.length > 0 &&
    !isCreatingNewProject &&
    canCreateProjectInEnvironment(browseEnvironment?.connection.phase);

  async function submitNewProject(): Promise<void> {
    if (newProjectFlow === null || !canSubmitNewProject || newProjectSubmittingRef.current) {
      return;
    }
    const closeProjectView = captureProjectViewClose();
    using projectOpen = captureProjectOpen();
    newProjectSubmittingRef.current = true;
    setIsCreatingNewProject(true);
    const created = await settlePromise(() =>
      createNewProject(
        {
          environmentId: newProjectFlow.environmentId,
          name: newProjectName,
        },
        (projectRef, project) => openSyncedProject(projectRef, project, projectOpen),
      ),
    );
    newProjectSubmittingRef.current = false;
    setIsCreatingNewProject(false);
    if (created._tag === "Failure") throw squashAtomCommandFailure(created);
    if (created.value) closeProjectView();
  }

  const browseTo = async (name: string): Promise<void> => {
    const nextQuery = appendBrowsePathSegment(browsePath.directoryPath, name);
    await browseNavigation.run(
      () => prefetchBrowsePath(getBrowseDirectoryPath(nextQuery)),
      () => {
        setHighlightedItemValue(null);
        setQuery(nextQuery);
        setBrowseGeneration((generation) => generation + 1);
      },
    );
  };

  const browseUp = async (): Promise<void> => {
    const parentPath = browsePath.parentPath;
    if (parentPath === null) {
      return;
    }

    const nextQuery = parentPath;
    await browseNavigation.run(
      () => prefetchBrowsePath(parentPath),
      () => {
        setHighlightedItemValue(null);
        setQuery(nextQuery);
        setBrowseGeneration((generation) => generation + 1);
      },
    );
  };

  const resolvedAddProjectPath = hasTrailingPathSeparator(query)
    ? (browseResult?.parentPath ?? query.trim())
    : (exactBrowseEntry?.fullPath ?? query.trim());

  const canBrowseUp = !relativePathNeedsActiveProject && browsePath.canBrowseUp;

  const browseGroups = buildBrowseGroups(
    {
      browseEntries: visibleBrowseEntries,
      browseQuery: query,
      canBrowseUp,
      upIcon: <CornerLeftUpIcon className={ITEM_ICON_CLASS} />,
      directoryIcon: <FolderIcon className={ITEM_ICON_CLASS} />,
      browseUp,
      browseTo,
    },
    messages,
  );
  const newProjectsRoot = newProjectFlow ? newProjectsRootFor(newProjectFlow.environmentId) : null;
  const newProjectPathPreview =
    newProjectsRoot === null ? null : getNewProjectPathPreview(newProjectsRoot, newProjectName);
  const showExistingProjectSources = (environmentId: EnvironmentId) => {
    const sourcesEnvironmentId = newProjectFlow?.sourcesEnvironmentId ?? null;
    if (sourcesEnvironmentId === environmentId) {
      popView();
      return;
    }
    if (sourcesEnvironmentId !== null) {
      dispatchSearch({ type: "back" });
    }
    popView();
    startAddProjectSourceSelection(environmentId);
  };
  const switchNewProjectEnvironment = (environmentId: EnvironmentId) => {
    setNewProjectFlow((flow) => (flow === null ? flow : { ...flow, environmentId }));
    setAddProjectEnvironmentId(environmentId);
  };
  const selectedNewProjectEnvironment =
    newProjectFlow === null
      ? undefined
      : newProjectEnvironmentOptions.find(
          (option) => option.environmentId === newProjectFlow.environmentId,
        );
  const showNewProjectMachines =
    newProjectFlow !== null &&
    (newProjectEnvironmentOptions.length > 1 ||
      (selectedNewProjectEnvironment === undefined && newProjectEnvironmentOptions.length > 0));
  const newProjectEnvironmentLabel = showNewProjectMachines
    ? (selectedNewProjectEnvironment?.label ??
      environmentLabelById.get(newProjectFlow.environmentId) ??
      null)
    : null;
  const newProjectMachineGroup: CommandPaletteView["groups"][number] | null =
    !showNewProjectMachines || newProjectFlow === null
      ? null
      : {
          value: "new-project-machines",
          label: gt`Workstations`,
          items: newProjectEnvironmentOptions.map((option) => ({
            ...buildEnvironmentItem(
              option,
              `new-project:environment:${option.environmentId}`,
              switchNewProjectEnvironment,
            ),
            ...(isCreatingNewProject ? { disabled: true } : {}),
            ...(option.environmentId === newProjectFlow.environmentId ? { checked: true } : {}),
          })),
        };
  const newProjectExistingGroup: CommandPaletteView["groups"][number] | null =
    newProjectFlow === null
      ? null
      : {
          value: "new-project-existing",
          label: "",
          items: [
            {
              kind: "action",
              value: "new-project:existing",
              searchTerms: [],
              title: gt`Add existing project`,
              description: gt`Open a folder on disk`,
              icon: <FolderPlusIcon className={ITEM_ICON_CLASS} />,
              trailing: (
                <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
              ),
              keepOpen: true,
              run: async () => {
                showExistingProjectSources(newProjectFlow.environmentId);
              },
            },
          ],
        };
  let displayedGroups: CommandPaletteView["groups"] = filteredGroups;
  if (newProjectFlow !== null) {
    displayedGroups = [
      ...(newProjectMachineGroup ? [newProjectMachineGroup] : []),
      ...(newProjectExistingGroup ? [newProjectExistingGroup] : []),
    ];
  } else if (isBrowsing || workspaceFolder !== null) {
    displayedGroups = isBrowsing && !relativePathNeedsActiveProject ? browseGroups : [];
  }
  const resultRows = buildCommandPaletteRows(displayedGroups);
  const autoHighlightsFirstRow = !isBrowsing && newProjectFlow === null;
  // Enter runs the first row until the user moves, so that row shows it.
  const activeItemValue =
    highlightedItemValue ?? (autoHighlightsFirstRow ? (resultRows.itemValues[0] ?? null) : null);

  const inputPlaceholder =
    workspaceFolder !== null
      ? gt`Choose a workspace folder`
      : newProjectFlow !== null
        ? gt`Project name`
        : getCommandPaletteInputPlaceholder(paletteMode, messages);
  const isSubmenu = paletteMode === "submenu" || paletteMode === "submenu-browse";
  const hasHighlightedBrowseItem = highlightedItemValue?.startsWith("browse:") ?? false;
  const canSubmitBrowsePath =
    isBrowsing &&
    !relativePathNeedsActiveProject &&
    canCreateProject &&
    (workspaceFolder === null || (!workspaceFolderPending && query.trim().length > 0)) &&
    canCreateProjectInEnvironment(browseEnvironment?.connection.phase);
  const willCreateProjectPath =
    workspaceFolder === null &&
    canSubmitBrowsePath &&
    !isBrowsePending &&
    browseAccessError === null &&
    query.trim().length > 0 &&
    !hasHighlightedBrowseItem &&
    (hasTrailingPathSeparator(query) ? !browseResult : exactBrowseEntry === null);
  const useMetaForMod = isMacPlatform(navigator.platform);
  const submitModifierLabel = useMetaForMod ? "\u2318" : "Ctrl";
  const submitActionLabel =
    workspaceFolder !== null
      ? gt`Use folder`
      : willCreateProjectPath
        ? gt`Create and add`
        : gt`Add`;
  const addShortcutLabel = hasHighlightedBrowseItem ? `${submitModifierLabel} Enter` : "Enter";
  const hasHighlightedNewProjectItem = newProjectFlow !== null && highlightedItemValue !== null;
  const createShortcutLabel = hasHighlightedNewProjectItem
    ? `${submitModifierLabel} Enter`
    : "Enter";

  function isPrimaryModifierPressed(event: KeyboardEvent<HTMLInputElement>): boolean {
    return useMetaForMod ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) {
      // Confirming an IME candidate must not submit a path or select a row.
      (event as typeof event & { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.();
      return;
    }

    const command = resolveShortcutCommand(event, keybindings, {
      platform: navigator.platform,
      context: { modelPickerOpen: false, editableFocus: true },
    });
    if (command === "thread.pin") {
      const highlightedItem = findHighlightedCommandPaletteItem(displayedGroups, activeItemValue);
      if (highlightedItem?.kind === "action" && highlightedItem.pin) {
        event.preventDefault();
        event.stopPropagation();
        highlightedItem.pin.toggle();
        return;
      }
    }
    // Global new-thread handlers ignore shortcuts while the palette is open.
    const isJump = threadJumpIndexFromCommand(command ?? "") !== null;
    const isNewThread =
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229 &&
      (command === "chat.new" ||
        command === "chat.newLocal" ||
        command === "chat.newWithoutProject");
    const matchingItem =
      isJump || isNewThread
        ? displayedGroups
            .flatMap((group) => group.items)
            .find((item) => item.shortcutCommand === command)
        : undefined;
    if (isJump || matchingItem) {
      (event as typeof event & { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.();
      event.preventDefault();
      event.stopPropagation();
      if (matchingItem) {
        executeItem(matchingItem);
      }
      return;
    }
    if (command === "thread.copyReference") {
      event.preventDefault();
      event.stopPropagation();
      if (activeThreadReferenceCopyTarget === null) return;
      setOpen(false);
      void copyActiveThreadReference();
      return;
    }
    // ChatView ignores shortcuts while the palette is open, so intercept find here.
    if (command === "chat.find" && activeThreadKey !== null && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      if (supportsThreadFind) openThreadFind(activeThreadKey);
      else
        toastManager.add({
          id: "thread-find-unavailable",
          title: gt`Thread search is unavailable on this server.`,
          description: gt`Update the server to enable it.`,
        });
      return;
    }

    if (
      newProjectFlow !== null &&
      event.key === "Enter" &&
      (!hasHighlightedNewProjectItem || isPrimaryModifierPressed(event)) &&
      // Enter that confirms an IME composition is part of typing the name.
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229
    ) {
      // Base UI would otherwise also click the highlighted row.
      (event as typeof event & { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.();
      event.preventDefault();
      void submitNewProject();
      return;
    }

    const shouldSubmitBrowsePath =
      canSubmitBrowsePath &&
      event.key === "Enter" &&
      (!hasHighlightedBrowseItem || isPrimaryModifierPressed(event));

    if (shouldSubmitBrowsePath) {
      event.preventDefault();
      void submitBrowseFolder(resolvedAddProjectPath);
      return;
    }

    if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;

    if (
      event.key === "Backspace" &&
      query === "" &&
      isSubmenu &&
      !event.repeat &&
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229
    ) {
      event.preventDefault();
      popView();
      return;
    }

    if (event.key === "Tab" && isBrowsing && !relativePathNeedsActiveProject) {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      const claimTab = () => {
        (event as typeof event & { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.();
        event.preventDefault();
      };
      if (highlightedItemValue === "browse:up") {
        claimTab();
        void browseUp();
        return;
      }
      const highlightedEntry = visibleBrowseEntries.find(
        (entry) => `browse:${entry.fullPath}` === highlightedItemValue,
      );
      const completion = highlightedEntry
        ? { name: highlightedEntry.name, isComplete: true }
        : getFilesystemBrowseTabCompletion(visibleBrowseEntries, browsePath.filterQuery);
      if (completion?.isComplete) {
        claimTab();
        void browseTo(completion.name);
      } else if (completion) {
        claimTab();
        setHighlightedItemValue(null);
        setQuery(`${browsePath.directoryPath}${completion.name}`);
      } else if (isBrowsePending) {
        // Nothing to complete yet; keep Tab so a fast typist is not thrown out while entries load.
        claimTab();
      }
      return;
    }

    // Virtualization may unmount the highlighted row; handle Enter directly instead of Base UI's click.
    if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      const highlightedItem = findHighlightedCommandPaletteItem(displayedGroups, activeItemValue);
      if (highlightedItem) {
        (event as typeof event & { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.();
        event.preventDefault();
        event.stopPropagation();
        executeItem(highlightedItem);
      }
    }
  }

  function executeItem(item: CommandPaletteActionItem | CommandPaletteSubmenuItem): void {
    if (item.disabled) {
      return;
    }

    if (item.kind === "submenu") {
      pushPaletteView(item);
      return;
    }

    if (!item.keepOpen) {
      setOpen(false);
    }

    void item.run().catch((error: unknown) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't run command`,
          description: thrownErrorMessage(error, m) ?? gt`An unexpected error occurred.`,
        }),
      );
    });
  }

  const submitButtonId = useId();
  const browseSubmitLabel = canCreateProject
    ? `${submitActionLabel} (${addShortcutLabel})`
    : workspaceFolder !== null
      ? gt`This connection cannot change threads.`
      : gt`This connection cannot add projects.`;
  const inputAccessory =
    newProjectFlow !== null ? (
      <CommandPaletteSubmitButton
        id={submitButtonId}
        label={isCreatingNewProject ? gt`Creating` : gt`Create`}
        shortcutLabel={createShortcutLabel}
        ariaLabel={gt`Create (${{ shortcut: createShortcutLabel }})`}
        tooltip={gt`Create (${{ shortcut: createShortcutLabel }})`}
        disabled={!canSubmitNewProject}
        onSubmit={() => {
          void submitNewProject();
        }}
      />
    ) : isBrowsing ? (
      <CommandPaletteSubmitButton
        id={submitButtonId}
        label={workspaceFolderPending ? gt`Saving…` : submitActionLabel}
        shortcutLabel={addShortcutLabel}
        ariaLabel={browseSubmitLabel}
        tooltip={browseSubmitLabel}
        disabled={
          !canCreateProject ||
          !canCreateProjectInEnvironment(browseEnvironment?.connection.phase) ||
          relativePathNeedsActiveProject ||
          (workspaceFolder !== null && !canSubmitBrowsePath)
        }
        onSubmit={() => {
          if (relativePathNeedsActiveProject) {
            return;
          }
          void submitBrowseFolder(resolvedAddProjectPath);
        }}
      />
    ) : null;

  const footerActionLabel =
    newProjectFlow !== null
      ? highlightedItemValue === null
        ? gt`Create`
        : gt`Select`
      : !canSubmitBrowsePath || hasHighlightedBrowseItem
        ? gt`Select`
        : undefined;

  const emptyStateMessage = relativePathNeedsActiveProject
    ? gt`Relative paths need an open project.`
    : willCreateProjectPath
      ? gt`Press Enter to create this folder and add it as a project.`
      : isBrowsing
        ? gt`No folders here.`
        : currentView?.groups[0]?.value === ADD_PROJECT_ENTRY_GROUP && !canCreateProject
          ? gt`This connection cannot add projects.`
          : workspaceFolder !== null
            ? gt`Type a folder path, such as ~/projects/my-app.`
            : isThreadSearchPending
              ? gt`Searching thread messages…`
              : isThreadSearchFailed
                ? gt`Couldn't search thread messages.`
                : undefined;

  return (
    <CommandPaletteContent
      key={`${viewStack.length}-${browseGeneration}-${isBrowsing}-${newProjectFlow ? "new-project" : "none"}`}
      aria-label={gt`Command palette`}
      autoHighlight={autoHighlightsFirstRow ? "always" : false}
      footerActionLabel={footerActionLabel}
      busyLabel={isThreadSearchPending && !isBrowsing ? gt`Searching messages…` : undefined}
      focusInput={!isCoarsePointer || currentView === null || isBrowsing || newProjectFlow !== null}
      inputAccessory={inputAccessory}
      onBack={isSubmenu ? popView : undefined}
      inputProps={{
        placeholder: inputPlaceholder,
        "aria-describedby": inputAccessory ? submitButtonId : undefined,
        ...(isBrowsing && !isSubmenu
          ? { startAddon: workspaceFolder === null ? <FolderPlusIcon /> : <FolderIcon /> }
          : {}),
        onKeyDown: handleKeyDown,
      }}
      mode="none"
      items={resultRows.itemValues}
      virtualized
      onItemHighlighted={(value, eventDetails) => {
        if (eventDetails.reason === "none" && highlightClearedRef.current) return;
        highlightClearedRef.current = false;
        setHighlightedItemValue(typeof value === "string" ? value : null);
        if (
          (eventDetails.reason === "keyboard" || eventDetails.reason === "pointer") &&
          threadSearchQuery.length > 0
        ) {
          setInteractedSearchQuery(threadSearchQuery);
        }
        const rowIndex = resultRows.rowIndexByItemIndex[eventDetails.index];
        if (eventDetails.reason === "keyboard" && rowIndex !== undefined) {
          scrollCommandPaletteRowIntoView(
            resultListRef.current,
            rowIndex,
            eventDetails.index === 0,
          );
        }
      }}
      onValueChange={(nextQuery, { event }) => handleQueryChange(nextQuery, event.target)}
      pendingSelectionRef={remountSelectionRef}
      showBackHint={isSubmenu}
      value={query}
    >
      {newProjectPathPreview !== null ? (
        <NewProjectSummary
          name={newProjectName}
          pathPreview={newProjectPathPreview}
          projectsRoot={newProjectsRoot}
          environmentLabel={newProjectEnvironmentLabel}
        />
      ) : null}
      {workspaceFolderError ? (
        <div role="alert" className="px-4 py-3 text-destructive-foreground text-sm">
          {workspaceFolderError}
        </div>
      ) : null}
      {browseAccessError ? (
        <div role="alert" className="px-4 py-3 text-sm text-muted-foreground">
          {browseAccessError}
        </div>
      ) : isBrowsePending && browseResult === null ? (
        <div role="status" className="px-4 py-3 text-sm text-muted-foreground">
          <T>Loading folders…</T>
        </div>
      ) : null}

      {browseAccessError || (isBrowsePending && browseResult === null) ? null : (
        <CommandPaletteVirtualizedResults
          rows={resultRows.rows}
          listRef={resultListRef}
          highlightedItemValue={activeItemValue}
          isActionsOnly={isActionsOnly}
          keybindings={keybindings}
          onExecuteItem={executeItem}
          emptyStateMessage={emptyStateMessage}
        />
      )}
    </CommandPaletteContent>
  );
}
