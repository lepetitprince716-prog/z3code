import { workspaceAreaProps } from "../lib/workspaceFocus";
import {
  Navigate,
  Outlet,
  createFileRoute,
  redirect,
  useLocation,
  useRouter,
} from "@tanstack/react-router";
import { Fragment, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useGT, useMessages } from "gt-react";

import { AppRouteModal, AppRouteModalClose } from "../components/AppRouteModal";
import { LeavingSettingsPage } from "../components/settings/LeavingSettingsPage";
import { ModalRouteErrorView } from "../components/RouteErrorView";
import { SettingsEmpty } from "../components/settings/SettingsEmpty";
import { SettingsGroup } from "../components/settings/SettingsGroup";
import {
  SettingsOfflineNotice,
  useSettingsConnecting,
} from "../components/settings/SettingsOfflineNotice";
import { SettingsPageFrame } from "../components/settings/SettingsPageHeader";
import { SettingsSidebarNav } from "../components/settings/SettingsSidebarNav";
import {
  SettingsScopeProvider,
  useOnlyWorkstation,
  useSettingsScope,
} from "../components/settings/SettingsScopeContext";
import { useEnvironments } from "../state/environments";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { usePanelAnimationSettings } from "../panelAnimations";
import { cn } from "../lib/utils";
import { SettingsScopeNotice } from "../components/settings/SettingsScopeNotice";
import {
  SETTINGS_DEVICE_ONLY_PATHS,
  SETTINGS_WORKSTATION_PATHS,
} from "../components/settings/SettingsScopeMenus";
import { SettingsPageContainer } from "../components/settings/settingsLayout";
import type { SettingsScopeSearch } from "../components/settings/settingsScope";
import { useRenderedSettingsPathname } from "../components/settings/useRenderedSettingsPathname";
import {
  PROJECTS_SETTINGS_PATH,
  retainSettingsScope,
  sharedSettingsScope,
  validateSettingsRouteSearch,
} from "../components/settings/settingsScopeNavigation";
import {
  getSettingsSearchTargetScope,
  getThreadAutoSettlementSearchAvailability,
  movedSettingsPath,
  settingsSearchTargetStep,
} from "../components/settings/settingsSearch";

const SETTINGS_WIDE_QUERY = "(min-width: 768px)";

/** Pages which show what they last read, and keep what is being typed, while a workstation is away. */
const SETTINGS_KEPT_OFFLINE: ReadonlySet<string> = new Set([
  "/settings/instructions",
  "/settings/threads",
  "/settings/worktrees",
  "/settings/keybindings",
  "/settings/maintenance",
  "/settings/labs",
]);

function SettingsScopeBoundary({
  pathname,
  connecting,
  children,
}: {
  pathname: string;
  connecting: boolean;
  children: ReactNode;
}) {
  const {
    scope,
    environments: scopeEnvironments,
    connectedEnvironments,
    settingsEnvironments,
  } = useSettingsScope();
  const { environments } = useEnvironments();
  const onlyWorkstation = useOnlyWorkstation();
  const gt = useGT();
  const m = useMessages();
  // A pending navigation's hash targets the page still loading, not the one on screen.
  const hash = useLocation({
    select: (location) => (location.pathname === pathname ? location.hash : ""),
  });
  const searchTarget = getSettingsSearchTargetScope(hash);
  const targetAvailability = searchTarget?.requiresThreadAutoSettlement
    ? getThreadAutoSettlementSearchAvailability(environments, scope)
    : null;
  if (
    scope.kind !== "unavailable" &&
    onlyWorkstation === null &&
    searchTarget &&
    targetAvailability &&
    !targetAvailability.isTargetAvailable
  ) {
    return (
      <SettingsScopeNotice
        target="environment"
        targetId={hash}
        eligibleEnvironmentIds={targetAvailability.eligibleEnvironmentIds}
      >
        {targetAvailability.eligibleEnvironmentIds.length > 0
          ? gt`${{ title: m(searchTarget.title) }} requires a supporting workstation. Choose one to continue.`
          : gt`${{ title: m(searchTarget.title) }} requires a supporting workstation. Connect or update a workstation to continue.`}
      </SettingsScopeNotice>
    );
  }
  const step = searchTarget
    ? settingsSearchTargetStep(searchTarget.scope, scope.kind, onlyWorkstation !== null)
    : "open";
  if (step === "open-for-all-projects") {
    return (
      <Navigate
        to={pathname}
        search={{ project: undefined, machine: undefined, checkout: undefined }}
        hash={hash}
        state
        replace
      />
    );
  }
  if (searchTarget && step === "choose-scope") {
    const target =
      searchTarget.scope === "environment" ||
      searchTarget.scope === "project" ||
      searchTarget.scope === "checkout"
        ? searchTarget.scope
        : "all";
    const { capability } = searchTarget;
    return (
      <SettingsScopeNotice
        target={target}
        targetId={hash}
        {...(capability
          ? {
              eligibleEnvironmentIds: environments
                .filter(
                  ({ serverConfig }) => serverConfig?.environment.capabilities[capability] === true,
                )
                .map(({ environmentId }) => environmentId),
            }
          : {})}
      >
        {gt`${{ title: m(searchTarget.title) }} can't be changed here. Choose where it applies to continue.`}
      </SettingsScopeNotice>
    );
  }
  // Diagnostics and Scheduled tasks show disconnected machines themselves, and an open editor must
  // keep its draft.
  if (
    SETTINGS_DEVICE_ONLY_PATHS.has(pathname) ||
    (pathname === "/settings/diagnostics" && scope.kind !== "unavailable") ||
    pathname === "/settings/scheduled-tasks"
  ) {
    return children;
  }
  // Projects explains a scope that is gone itself, and lists what it knows without a connection.
  const isProjects = pathname === PROJECTS_SETTINGS_PATH;
  if (scope.kind === "unavailable" && !isProjects)
    return (
      <SettingsPageContainer>
        <SettingsGroup>
          <SettingsEmpty title={scope.message} />
        </SettingsGroup>
      </SettingsPageContainer>
    );
  const isOffline = scope.kind !== "unavailable" && connectedEnvironments.length === 0;
  const showsPage =
    isProjects ||
    !isOffline ||
    (SETTINGS_KEPT_OFFLINE.has(pathname) && settingsEnvironments.length > 0);
  return (
    <>
      {isOffline ? (
        <SettingsOfflineNotice
          environments={scopeEnvironments}
          connecting={connecting}
          quiet={showsPage}
        />
      ) : null}
      {showsPage ? children : null}
    </>
  );
}

function SettingsContentLayout() {
  const gt = useGT();
  const contentArea = workspaceAreaProps("settings", 1, gt`Settings content`);
  const navPathname = useLocation({ select: (location) => location.pathname });
  const pathname = useRenderedSettingsPathname();
  const { search, environment, environments, connectedEnvironments } = useSettingsScope();
  // Lives here so that moving between pages does not start the wait over.
  const connecting = useSettingsConnecting(environments);
  const contentScopeKey =
    pathname === "/settings/diagnostics" ||
    pathname === "/settings/network" ||
    pathname === "/settings/providers"
      ? environment?.environmentId
      : JSON.stringify(search);
  const isWide = useMediaQuery(SETTINGS_WIDE_QUERY);
  // Below md the section list is a page of its own.
  const showsList = pathname === "/settings";
  const pageRef = useRef<HTMLDivElement>(null);
  const { active: slides, durationMs } = usePanelAnimationSettings();
  const slideDurationMs = slides && !isWide ? durationMs : 0;
  // The list is already in place when settings opens on it.
  const [openedPathname] = useState(pathname);
  const [hasMoved, setHasMoved] = useState(false);
  if (!hasMoved && pathname !== openedPathname) setHasMoved(true);

  return (
    <AppRouteModal label={gt`Settings`} size="settings">
      <div
        className="relative flex min-h-0 flex-1 overflow-clip"
        style={
          {
            "--settings-slide-duration": `${slideDurationMs}ms`,
          } as CSSProperties
        }
      >
        <SettingsSidebarNav
          pathname={navPathname}
          close={<AppRouteModalClose />}
          className={cn(
            // Below md it lies on the page, slides off it to the left and back over it.
            "max-md:absolute max-md:inset-0 max-md:z-10 max-md:transition-[translate,display] max-md:transition-discrete max-md:duration-(--settings-slide-duration) max-md:ease-out",
            hasMoved && "max-md:starting:-translate-x-full",
            !showsList && "max-md:pointer-events-none max-md:hidden max-md:-translate-x-full",
          )}
        />
        <LeavingSettingsPage pageRef={pageRef} showsList={showsList} durationMs={slideDurationMs} />
        <div
          ref={pageRef}
          {...contentArea}
          className={cn("flex min-h-0 min-w-0 flex-1 flex-col", showsList && "max-md:hidden")}
        >
          {showsList ? (
            isWide ? (
              <Navigate to="/settings/general" replace />
            ) : null
          ) : (
            <SettingsPageFrame pathname={pathname} close={<AppRouteModalClose />}>
              <div
                // Reconnect gives way to the page it brings back.
                data-workspace-focus-place={connectedEnvironments.length === 0 ? true : undefined}
                className="flex min-h-0 flex-1 flex-col"
              >
                <Fragment key={contentScopeKey}>
                  <SettingsScopeBoundary pathname={pathname} connecting={connecting}>
                    <Outlet />
                  </SettingsScopeBoundary>
                </Fragment>
              </div>
            </SettingsPageFrame>
          )}
        </div>
      </div>
    </AppRouteModal>
  );
}

function SettingsRouteLayout() {
  const rawSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const pathname = useRenderedSettingsPathname();
  const [storedSharedSearch, setSharedSearch] = useState<SettingsScopeSearch>({});
  const sharedSearch = sharedSettingsScope(storedSharedSearch, pathname, rawSearch);
  if (sharedSearch !== storedSharedSearch) setSharedSearch(sharedSearch);
  return (
    <SettingsScopeProvider
      search={SETTINGS_WORKSTATION_PATHS.has(pathname) ? { machine: rawSearch.machine } : rawSearch}
      sharedSearch={sharedSearch}
      singleEnvironment={
        pathname === "/settings/diagnostics" ||
        pathname === "/settings/network" ||
        pathname === "/settings/providers" ||
        pathname === "/settings/tools"
      }
      deviceOnly={SETTINGS_DEVICE_ONLY_PATHS.has(pathname)}
      onChange={(next) => {
        // Send every axis so retain middleware recognizes "all" as an explicit target.
        void navigate({
          // Read at call time: subscribing would hand every scope consumer a new context value on
          // each click. A pending navigation's target wins over the page still on screen.
          to: router.state.location.pathname,
          search: () => ({
            project: next.project,
            machine: next.machine,
            checkout: next.checkout,
          }),
          hash: "",
          resetScroll: false,
        });
      }}
    >
      <SettingsContentLayout />
    </SettingsScopeProvider>
  );
}

export const Route = createFileRoute("/_chat/settings")({
  validateSearch: validateSettingsRouteSearch,
  search: { middlewares: [retainSettingsScope] },
  beforeLoad: async ({ location }) => {
    if (location.pathname === "/settings" && window.matchMedia(SETTINGS_WIDE_QUERY).matches) {
      throw redirect({ to: "/settings/general", replace: true });
    }
    const moved = movedSettingsPath(location.pathname, location.hash);
    if (moved) throw redirect({ to: moved, search: true, hash: true, replace: true });
  },
  component: SettingsRouteLayout,
  errorComponent: ModalRouteErrorView,
  // The error page has to be there when a chunk is not.
  codeSplitGroupings: [["component"]],
});
