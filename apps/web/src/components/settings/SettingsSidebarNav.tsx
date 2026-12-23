import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArchiveIcon,
  FlaskConicalIcon,
  BotIcon,
  ChevronRightIcon,
  PlugIcon,
  CalendarClockIcon,
  FolderTreeIcon,
  InfoIcon,
  MessageSquareTextIcon,
  MessagesSquareIcon,
  NetworkIcon,
  PanelsTopLeftIcon,
  KeyboardIcon,
  ListTodoIcon,
  PaletteIcon,
  ScrollTextIcon,
  SearchIcon,
  ServerIcon,
  Settings2Icon,
  ShieldCheckIcon,
  ActivityIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { resolveEventKeys } from "@t3tools/shared/keybindings";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { SidebarInput } from "../ui/sidebar";
import { useOptionalSettingsScope } from "./SettingsScopeContext";
import { PROJECTS_SETTINGS_PATH, settingsSectionSearch } from "./settingsScopeNavigation";
import { scrollToSettingsTarget } from "./settingsLayout";
import { useSettingsSectionPrefetch } from "./useSettingsSectionPrefetch";
import {
  searchSettings,
  revealSettingsSearchTarget,
  settingsNavGroups,
  SETTINGS_DETAIL_PAGE_PARENTS,
  SETTINGS_NAV_LABELS,
  SETTINGS_SECTION_LABELS,
  type SettingsPath,
  type SettingsSearchItem,
} from "./settingsSearch";
import { useAvailableSettingsSearchItems } from "./useAvailableSettingsSearchItems";
import { handleSettingsSectionKeyDown } from "./settingsSectionNavigation";
import { workspaceAreaProps } from "../../lib/workspaceFocus";

const SETTINGS_SECTION_ICONS: Readonly<
  Record<SettingsPath, ComponentType<{ className?: string }>>
> = {
  "/settings/general": Settings2Icon,
  "/settings/diagnostics": ActivityIcon,
  "/settings/appearance": PaletteIcon,
  "/settings/chat": MessageSquareTextIcon,
  "/settings/projects": PanelsTopLeftIcon,
  "/settings/keybindings": KeyboardIcon,
  "/settings/providers": BotIcon,
  "/settings/tools": PlugIcon,
  "/settings/instructions": ScrollTextIcon,
  "/settings/threads": MessagesSquareIcon,
  "/settings/scheduled-tasks": CalendarClockIcon,
  "/settings/tasks": ListTodoIcon,
  "/settings/worktrees": FolderTreeIcon,
  "/settings/network": NetworkIcon,
  "/settings/connections": ServerIcon,
  "/settings/access": ShieldCheckIcon,
  "/settings/maintenance": WrenchIcon,
  "/settings/labs": FlaskConicalIcon,
  "/settings/about": InfoIcon,
  "/settings/archived": ArchiveIcon,
};

function scrollRowIntoView(row: HTMLElement | null) {
  row?.scrollIntoView({ block: "nearest" });
}

function SettingsNavRow({
  to,
  isActive,
  className,
  children,
  ...props
}: ComponentProps<"button"> & { readonly to: SettingsPath; readonly isActive: boolean }) {
  const Icon = SETTINGS_SECTION_ICONS[to];
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "flex min-h-7 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-sm outline-none transition-colors duration-120 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-11 max-md:min-h-11 max-md:gap-3 max-md:px-3",
        isActive
          ? "bg-sidebar-row-selected font-medium text-sidebar-foreground"
          : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground max-md:text-sidebar-foreground",
        className,
      )}
    >
      <Icon className="size-4 shrink-0" />
      {children}
    </button>
  );
}

export function SettingsSidebarNav({
  pathname,
  close,
  className,
}: {
  pathname: string;
  /** Shown while the list is a page of its own. */
  close?: ReactNode;
  className?: string | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const navArea = workspaceAreaProps("settings-nav", 0, gt`Settings sections`);
  const navigate = useNavigate();
  const sharedSearch = useOptionalSettingsScope()?.sharedSearch ?? {};
  const preloadSection = useSettingsSectionPrefetch();
  const currentHash = useLocation({ select: (location) => location.hash });
  const activePath = SETTINGS_DETAIL_PAGE_PARENTS[pathname] ?? pathname;
  // As a page of its own the list stays in history, so Back returns to it.
  const isListPage = pathname === "/settings";
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  const [scrollActiveResult, setScrollActiveResult] = useState(true);
  const searchableItems = useAvailableSettingsSearchItems();
  const results = searchSettings(query, searchableItems, m);
  const isSearching = query.trim().length > 0;
  const hasResults = results.length > 0;
  const maxResultIndex = Math.max(results.length - 1, 0);
  // Persist the clamp so a shrink-then-recover of results keeps the clamped highlight.
  if (activeResultIndex > maxResultIndex) {
    setScrollActiveResult(true);
    setActiveResultIndex(maxResultIndex);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the find and slash search shortcuts
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const eventKeys = resolveEventKeys(event);
      const isFindShortcut =
        eventKeys.has("f") && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
      // Shift is allowed only when the layout types "/" with it (German Shift+7); Shift on
      // the physical Slash key types "?" or "," instead.
      const isSlashShortcut =
        eventKeys.has("/") &&
        (event.key === "/" || !event.shiftKey) &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey;
      if (!isFindShortcut && !isSlashShortcut) return;

      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ((isSlashShortcut &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)) ||
          target.closest(
            '[role="dialog"]:not([data-app-modal]), [aria-modal="true"]:not([data-app-modal]), [data-slot$="popup"]:not([data-app-modal]), [data-context-menu="true"], [data-keybinding-capture]',
          ) !== null)
      ) {
        return;
      }

      const input = searchInputRef.current;
      // A narrow window hides the list behind the open page, where the browser's own find applies.
      if (!input?.checkVisibility()) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleSectionClick = (to: SettingsPath) => {
    void navigate({
      to,
      search: () => settingsSectionSearch(to, sharedSearch),
      hash: "",
      replace: !isListPage,
      hashScrollIntoView: false,
    });
  };

  const clearSearch = () => {
    setQuery("");
    setScrollActiveResult(true);
    setActiveResultIndex(0);
  };
  const handleSearchResultClick = (item: SettingsSearchItem) => {
    clearSearch();
    const targetId = item.targetId ?? item.id;
    revealSettingsSearchTarget(targetId);
    if (pathname === item.to && currentHash.replace(/^#/, "") === targetId) {
      scrollToSettingsTarget(targetId);
      return;
    }
    // A setting of a project opens in the project at hand, if there is one.
    const staysInProject =
      item.to === PROJECTS_SETTINGS_PATH && item.scope !== "environment-defaults";
    void navigate({
      to: item.to,
      ...(staysInProject ? {} : { search: () => settingsSectionSearch(item.to, sharedSearch) }),
      hash: targetId,
      replace: !isListPage,
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: true },
    });
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && (query || event.repeat)) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
      return;
    }
    if (results.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (activeResultIndex + 1) % results.length;
      setScrollActiveResult(true);
      setActiveResultIndex(next);
      const result = results[next];
      if (result) preloadSection(result.to);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = (activeResultIndex - 1 + results.length) % results.length;
      setScrollActiveResult(true);
      setActiveResultIndex(next);
      const result = results[next];
      if (result) preloadSection(result.to);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const result = results[activeResultIndex];
      if (result) handleSearchResultClick(result);
    }
  };

  return (
    <nav
      {...navArea}
      role="navigation"
      data-sidebar-palette=""
      className={cn(
        "flex w-56 shrink-0 flex-col bg-sidebar text-sidebar-foreground outline-none max-md:w-full",
        className,
      )}
    >
      <header className="flex h-14 shrink-0 items-center justify-between ps-5 pe-2 md:hidden">
        <h1 className="text-xl font-semibold">
          <T>Settings</T>
        </h1>
        {close}
      </header>
      <div className="px-2 md:pt-3">
        <div className="flex h-8 items-center gap-2.5 rounded-lg bg-sidebar-control-surface px-2.5 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-inset has-[input:focus-visible]:ring-ring max-md:h-10 max-md:px-3">
          <SearchIcon className="size-4 shrink-0 text-sidebar-muted-foreground" />
          {/* Native search inputs clear on Escape even during IME composition. */}
          <SidebarInput
            ref={searchInputRef}
            nativeInput
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setScrollActiveResult(true);
              setActiveResultIndex(0);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder={gt`Search`}
            aria-label={gt`Search settings`}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={isSearching && hasResults}
            aria-controls={isSearching && hasResults ? "settings-search-results" : undefined}
            aria-activedescendant={
              isSearching && results[activeResultIndex]
                ? `settings-search-result-${results[activeResultIndex].id}`
                : undefined
            }
            className="min-w-0 flex-1"
          />
          {isSearching ? (
            <Button
              type="button"
              size="icon-micro"
              variant="ghost-muted"
              aria-label={gt`Clear settings search`}
              onClick={() => {
                clearSearch();
                searchInputRef.current?.focus();
              }}
            >
              <XIcon className="size-3" />
            </Button>
          ) : (
            <span className="contents max-md:hidden">
              <Kbd>/</Kbd>
            </span>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-2 pb-3">
        {isSearching ? (
          hasResults ? (
            <div
              id="settings-search-results"
              role="listbox"
              aria-label={gt`Settings search results`}
            >
              {results.map((item, index) => (
                <div
                  key={item.id}
                  role="presentation"
                  ref={
                    scrollActiveResult && index === activeResultIndex
                      ? scrollRowIntoView
                      : undefined
                  }
                >
                  <SettingsNavRow
                    id={`settings-search-result-${item.id}`}
                    role="option"
                    aria-selected={index === activeResultIndex}
                    tabIndex={-1}
                    to={item.to}
                    isActive={index === activeResultIndex}
                    className="min-h-11"
                    onMouseMove={() => {
                      setScrollActiveResult(false);
                      setActiveResultIndex(index);
                    }}
                    onPointerEnter={() => preloadSection(item.to)}
                    onClick={() => handleSearchResultClick(item)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-sidebar-foreground">
                        {m(item.title)}
                      </span>
                      <span className="block truncate text-xs font-normal text-sidebar-muted-foreground">
                        {m(SETTINGS_SECTION_LABELS[item.to])}
                      </span>
                    </span>
                  </SettingsNavRow>
                </div>
              ))}
            </div>
          ) : (
            <p role="status" className="px-2.5 py-6 text-xs text-sidebar-muted-foreground">
              <T>No settings found</T>
            </p>
          )
        ) : (
          <div
            onKeyDown={handleSettingsSectionKeyDown}
            className="flex flex-col gap-3 max-md:gap-4"
          >
            {settingsNavGroups.map((group, index) => (
              <div key={group.paths[0]}>
                <h3
                  id={`settings-nav-group-${index}`}
                  className={
                    group.headingHidden
                      ? "sr-only"
                      : "px-2.5 pb-1 text-xs font-medium text-sidebar-muted-foreground max-md:px-3"
                  }
                >
                  {m(group.heading)}
                </h3>
                {/* The heading stays outside the group it names so NVDA does not read the name twice. */}
                <div role="group" aria-labelledby={`settings-nav-group-${index}`}>
                  {group.paths.map((to) => {
                    const isActive = activePath === to;
                    return (
                      <SettingsNavRow
                        key={to}
                        to={to}
                        isActive={isActive}
                        ref={isActive ? scrollRowIntoView : undefined}
                        data-settings-section={to}
                        aria-current={isActive ? "page" : undefined}
                        onPointerEnter={() => preloadSection(to)}
                        onFocus={() => preloadSection(to)}
                        onClick={() => handleSectionClick(to)}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {m(SETTINGS_NAV_LABELS[to])}
                        </span>
                        <ChevronRightIcon
                          aria-hidden
                          className="size-3.5 shrink-0 text-secondary-label md:hidden"
                        />
                      </SettingsNavRow>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </nav>
  );
}
