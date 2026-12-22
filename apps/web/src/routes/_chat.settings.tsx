import { workspaceAreaProps } from "../lib/workspaceFocus";
import {
  Navigate,
  Outlet,
  createFileRoute,
  redirect,
  useLocation,
  useRouter,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useGT, useMessages } from "gt-react";

import { AppRouteModal, AppRouteModalClose } from "../components/AppRouteModal";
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
  useSettingsScope,
} from "../components/settings/SettingsScopeContext";
import { useEnvironments } from "../state/environments";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "../lib/utils";
import { SettingsScopeNotice } from "../components/settings/SettingsScopeNotice";
import { SETTINGS_DEVICE_ONLY_PATHS } from "../components/settings/SettingsScopeMenus";
import { SettingsPageContainer } from "../components/settings/settingsLayout";
import { useRenderedSettingsPathname } from "../components/settings/useRenderedSettingsPathname";
import {
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "../components/settings/settingsScopeNavigation";
import {
  getSettingsSearchTargetScope,
  getThreadAutoSettlementSearchAvailability,
  isSettingsSearchScopeAvailable,
  movedSettingsPath,
} from "../components/settings/settingsSearch";

const SETTINGS_WIDE_QUERY = "(min-width: 768px)";

/** Pages of plain settings, which show their last known values while a workstation is away. */
const SETTINGS_KEPT_OFFLINE: ReadonlySet<string> = new Set([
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
  if (
    scope.kind !== "unavailable" &&
    searchTarget &&
    !isSettingsSearchScopeAvailable(searchTarget.scope, scope.kind)
  ) {
    const target =
      searchTarget.scope === "environment" ||
      searchTarget.scope === "project" ||
      searchTarget.scope === "checkout"
        ? searchTarget.scope
        : "all";
    return (
      <SettingsScopeNotice target={target} targetId={hash}>
        {gt`${{ title: m(searchTarget.title) }} can't be changed here. Choose where it applies to continue.`}
      </SettingsScopeNotice>
    );
  }
  // Scheduled tasks shows disconnected machines itself and must keep an open editor's draft.
  if (
    SETTINGS_DEVICE_ONLY_PATHS.has(pathname) ||
    pathname === "/settings/projects" ||
    pathname === "/settings/scheduled-tasks"
  ) {
    return children;
  }
  if (scope.kind === "unavailable")
    return (
      <SettingsPageContainer>
        <SettingsGroup>
          <SettingsEmpty title={scope.message} />
        </SettingsGroup>
      </SettingsPageContainer>
    );
  const isOffline = connectedEnvironments.length === 0;
  const showsPage =
    !isOffline || (SETTINGS_KEPT_OFFLINE.has(pathname) && settingsEnvironments.length > 0);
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
  const { search, environment, environments } = useSettingsScope();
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

  return (
    <AppRouteModal label={gt`Settings`} size="settings">
      <div className="flex min-h-0 flex-1">
        <SettingsSidebarNav
          pathname={navPathname}
          close={<AppRouteModalClose />}
          className={cn("settings-slide-list", !showsList && "max-md:hidden")}
        />
        <div
          {...contentArea}
          className={cn(
            "settings-slide-page flex min-h-0 min-w-0 flex-1 flex-col",
            showsList && "max-md:hidden",
          )}
        >
          {showsList ? (
            isWide ? (
              <Navigate to="/settings/general" replace />
            ) : null
          ) : (
            <SettingsPageFrame pathname={pathname} close={<AppRouteModalClose />}>
              <div key={contentScopeKey} className="flex min-h-0 flex-1 flex-col">
                <SettingsScopeBoundary pathname={pathname} connecting={connecting}>
                  <Outlet />
                </SettingsScopeBoundary>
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
  return (
    <SettingsScopeProvider
      search={rawSearch}
      singleEnvironment={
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
});
