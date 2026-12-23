import { SettingsGroup } from "./SettingsGroup";
import { AuthSettingsWriteScope } from "@t3tools/contracts";
import { usePrimaryEnvironmentId, usePrimaryEnvironment } from "../../state/environments";
import { useEnvironmentScope, useEnvironmentsWithScope } from "../../state/session";

import { ChevronDownIcon, Undo2Icon } from "lucide-react";
import { type ServerSettings } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { createContext, type ComponentPropsWithoutRef, type ReactNode, useContext } from "react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { PRIMARY_SETTINGS_UNAVAILABLE_MESSAGE } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useOnlyWorkstation, useOptionalSettingsScope } from "./SettingsScopeContext";
import { SettingsPageHeaderContent } from "./SettingsPageHeader";
import {
  isProjectScopedSettingKey,
  listProjectOverrides,
  type ProjectOverrideEntry,
  scopedSettingsAreMixed,
  scopedSettingsSource,
} from "./scopedSettings";
import { useClearProjectOverrides, useClearScopedSettings } from "./useScopedSettings";
import {
  isEnvironmentSettingCustomized,
  SettingInheritance,
  type SettingInheritanceState,
  type SettingOverridingProject,
} from "./SettingInheritance";

const EMPTY_SETTING_KEYS: readonly (keyof ServerSettings)[] = [];

declare module "@tanstack/react-router" {
  interface HistoryState {
    settingsTargetHighlight?: boolean;
    /** Set when a list on a settings page opened this item, so Back returns to that list. */
    settingsDetail?: boolean;
  }
}

interface SettingsSearchTargetContextValue {
  readonly targetId: string | null;
  readonly highlightTarget: boolean;
  readonly onTargetHandled: () => void;
}

const noop = () => undefined;
const SettingsSearchTargetContext = createContext<SettingsSearchTargetContextValue>({
  targetId: null,
  highlightTarget: true,
  onTargetHandled: noop,
});

function SettingsSearchTargetProvider({
  targetId,
  highlightTarget = true,
  onTargetHandled = noop,
  children,
}: {
  targetId: string | null;
  highlightTarget?: boolean;
  onTargetHandled?: () => void;
  children: ReactNode;
}) {
  const value = { targetId, highlightTarget, onTargetHandled };
  return <SettingsSearchTargetContext value={value}>{children}</SettingsSearchTargetContext>;
}

let pendingTargetScroll: AbortController | undefined;

function scrollAndFocusSettingsTarget(target: HTMLElement, highlight = true): void {
  pendingTargetScroll?.abort();
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const markedScrollTarget =
    typeof target.querySelector === "function"
      ? target.querySelector<HTMLElement>(":scope > [data-settings-scroll-target]")
      : null;
  const scrollTarget =
    markedScrollTarget ??
    (target.tagName === "SECTION" && target.firstElementChild
      ? (target.firstElementChild as HTMLElement)
      : target);

  const scroll = () =>
    scrollTarget.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      // The middle of a block taller than the page would leave its heading out of view.
      block: scrollTarget.offsetHeight > window.innerHeight / 2 ? "start" : "center",
    });
  scroll();
  const panel = target.parentElement?.closest<HTMLElement>(
    '[data-slot="collapsible-panel"][data-open]',
  );
  const heightTransition = () =>
    panel
      ?.getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSTransition && animation.transitionProperty === "height",
      );
  if (panel && (panel.hasAttribute("data-starting-style") || heightTransition())) {
    const controller = new AbortController();
    pendingTargetScroll = controller;
    const { signal } = controller;
    const finishScroll = () => {
      if (signal.aborted) return;
      controller.abort();
      if (
        panel.hasAttribute("data-open") &&
        target.isConnected &&
        document.activeElement === target
      ) {
        scroll();
      }
    };
    const waitForHeight = () => {
      const transition = heightTransition();
      if (transition) {
        void transition.finished.then(finishScroll, () => controller.abort());
      } else {
        finishScroll();
      }
    };
    // Base UI clears the starting style before the height transition finishes.
    if (panel.hasAttribute("data-starting-style")) {
      const observer = new MutationObserver(() => {
        if (!panel.hasAttribute("data-starting-style")) {
          observer.disconnect();
          waitForHeight();
        }
      });
      observer.observe(panel, { attributes: true, attributeFilter: ["data-starting-style"] });
      signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    } else {
      waitForHeight();
    }
    target.addEventListener("blur", () => controller.abort(), { once: true, signal });
  }
  target.focus({ preventScroll: true });
  target.classList.remove("settings-search-target-pulse");
  if (!highlight || prefersReducedMotion) return;
  void target.offsetWidth;
  target.classList.add("settings-search-target-pulse");
  target.addEventListener("blur", () => target.classList.remove("settings-search-target-pulse"), {
    once: true,
  });
}

export function useSettingsSearchTargetId(): string | null {
  return useContext(SettingsSearchTargetContext).targetId;
}

export function useSettingsSearchTarget<T extends HTMLElement>(id: string | undefined) {
  const { targetId, highlightTarget, onTargetHandled } = useContext(SettingsSearchTargetContext);
  const isSearchTarget = id !== undefined && id === targetId;
  const targetRef = (target: T | null) => {
    if (target && isSearchTarget) {
      scrollAndFocusSettingsTarget(target, highlightTarget);
      onTargetHandled();
    }
  };

  return targetRef;
}

export function SettingsSearchTarget({
  children,
  // `searchableSetting` names the target for search; as an HTML title it shows a native tooltip.
  title: _searchTitle,
  ...targetProps
}: ComponentPropsWithoutRef<"div">) {
  const targetRef = useSettingsSearchTarget<HTMLDivElement>(targetProps.id);
  return (
    <div {...targetProps} ref={targetRef} tabIndex={targetProps.id ? -1 : targetProps.tabIndex}>
      {children}
    </div>
  );
}

/** Settings pickers reuse composer controls but look like the selects beside them. */
export const SETTINGS_PICKER_TRIGGER = {
  triggerClassName:
    "h-auto min-h-9 w-40 min-w-0 max-w-none shrink-0 justify-between rounded-lg border-input not-dark:bg-background px-[calc(--spacing(2.5)-1px)] text-sm font-normal text-foreground hover:bg-accent sm:min-h-7 sm:w-48 text-start sm:max-w-none [&_[data-composer-control-label]]:min-w-0 [&_[data-composer-control-label]]:grow [&_[data-composer-control-label]]:truncate",
  triggerSuffix: (
    <span className="ms-auto -me-0.5">
      <ChevronDownIcon aria-hidden className="size-3.5 text-icon-muted" />
    </span>
  ),
};

export function SettingsSection({
  title,
  hideTitle = false,
  icon,
  titleAction,
  headerAction,
  description,
  bare = false,
  children,
  className,
  ...sectionProps
}: ComponentPropsWithoutRef<"section"> & {
  title: string;
  hideTitle?: boolean;
  icon?: ReactNode;
  titleAction?: ReactNode;
  headerAction?: ReactNode;
  /** A line under the title on what the section is for, when its rows don't say. */
  description?: ReactNode;
  /** For content that brings its own surface, such as cards or a map. */
  bare?: boolean;
  children: ReactNode;
}) {
  const targetRef = useSettingsSearchTarget<HTMLElement>(sectionProps.id);
  const scrollTarget = { "data-settings-scroll-target": hideTitle ? "" : undefined };

  return (
    <section
      {...sectionProps}
      ref={targetRef}
      tabIndex={sectionProps.id ? -1 : sectionProps.tabIndex}
      className={cn("outline-none", !hideTitle && "space-y-2", className)}
    >
      {hideTitle ? (
        <h2 className="sr-only">{title}</h2>
      ) : (
        <div
          data-settings-scroll-target
          className="flex min-h-7 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4"
        >
          <div className="flex min-w-0 items-center gap-1">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              {icon}
              {title}
            </h2>
            {titleAction}
          </div>
          {headerAction ? (
            <div className="ms-auto flex items-center gap-1">{headerAction}</div>
          ) : null}
          {description ? (
            <p className="w-full text-pretty text-xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
      )}
      {bare ? (
        <div {...scrollTarget}>{children}</div>
      ) : (
        <SettingsGroup {...scrollTarget}>{children}</SettingsGroup>
      )}
    </section>
  );
}

function projectOverrides(
  context: ReturnType<typeof useOptionalSettingsScope>,
  scopedKeys: ReadonlyArray<keyof ServerSettings>,
): SettingOverridingProject[] {
  if (context === null || scopedKeys.length === 0) return [];
  return listProjectOverrides(context.settingsEnvironments, scopedKeys).flatMap((entry) => {
    const group = context.groups.find((candidate) =>
      candidate.memberProjects.some(
        (member) => member.environmentId === entry.environmentId && member.id === entry.projectId,
      ),
    );
    if (!group) return [];
    return [
      {
        ...entry,
        label: group.displayName,
        open: () =>
          context.selectScope({
            project: group.projectKey,
            ...(context.search.machine ? { machine: context.search.machine } : {}),
          }),
      },
    ];
  });
}

const INERT_CONTROL_CLASS_NAME =
  "flex max-w-full items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** A control that cannot be used here, with the reason on hover, focus or tap. */
export function InertControl({
  reason,
  children,
}: {
  readonly reason: string;
  readonly children: ReactNode;
}) {
  const isTouch = useMediaQuery({ pointer: "coarse" });
  const shown = (
    <div
      inert
      className="flex w-full min-w-0 items-center gap-2 opacity-50 [&_:disabled]:opacity-100! [&_[data-disabled]]:opacity-100!"
    >
      {children}
    </div>
  );
  return isTouch ? (
    <Popover>
      <PopoverTrigger nativeButton={false} render={<span className={INERT_CONTROL_CLASS_NAME} />}>
        {shown}
      </PopoverTrigger>
      <PopoverPopup tooltipStyle side="top" align="end">
        <p className="max-w-64 text-pretty">{reason}</p>
      </PopoverPopup>
    </Popover>
  ) : (
    <SharedTooltipTrigger
      render={<span tabIndex={0} className={INERT_CONTROL_CLASS_NAME} />}
      label={reason}
    >
      {shown}
    </SharedTooltipTrigger>
  );
}

export function SettingsRow({
  title,
  description,
  status,
  resetAction,
  onResetOverride,
  control,
  serverScoped = false,
  devicePreference = false,
  settingKeys = EMPTY_SETTING_KEYS,
  mixed: mixedOverride,
  wide = false,
  children,
  className,
  ...rowProps
}: Omit<ComponentPropsWithoutRef<"div">, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  status?: ReactNode;
  resetAction?: ReactNode;
  onResetOverride?: () => void;
  control?: ReactNode;
  serverScoped?: boolean;
  /** Saved on this device, so a project cannot override it and the row is read-only there. */
  devicePreference?: boolean;
  settingKeys?: readonly (keyof ServerSettings)[];
  mixed?: boolean;
  /** The control is a text field or several controls, which need their own line on a narrow page. */
  wide?: boolean;
  children?: ReactNode;
}) {
  const gt = useGT();
  const targetRef = useSettingsSearchTarget<HTMLDivElement>(rowProps.id);
  const context = useOptionalSettingsScope();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const primaryEnvironment = usePrimaryEnvironment();
  const onlyWorkstation = useOnlyWorkstation();
  const primaryCanWrite = useEnvironmentScope(primaryEnvironmentId, AuthSettingsWriteScope);
  const writableIds = useEnvironmentsWithScope(
    context?.connectedEnvironments ?? [],
    AuthSettingsWriteScope,
  );
  const isConnected = context
    ? context.connectedEnvironments.length > 0
    : primaryEnvironment?.connection.phase === "connected";
  const canWriteSettings = context
    ? isConnected &&
      context.connectedEnvironments.every((target) => writableIds.has(target.environmentId))
    : primaryCanWrite;
  const clearOverrides = useClearScopedSettings();
  const clearProjectOverrides = useClearProjectOverrides();
  const isProjectScope =
    context !== null && (context.scope.kind === "project" || context.scope.kind === "checkout");
  const scopedKeys = settingKeys.filter(isProjectScopedSettingKey);
  const environmentWide = isProjectScope && serverScoped && scopedKeys.length === 0;
  const deviceReadOnly = isProjectScope && devicePreference;
  const mixed =
    mixedOverride ?? (context !== null && scopedSettingsAreMixed(context.targets, settingKeys));
  const source =
    context && isProjectScope ? scopedSettingsSource(context.targets, scopedKeys) : null;
  const unavailable = serverScoped && (!isConnected || !canWriteSettings);
  const inheritedFrom =
    source === "environment" && context?.scope.environmentIds.length === 1
      ? (context.environments.find(
          (environment) => environment.environmentId === context.scope.environmentIds[0],
        )?.label ?? null)
      : null;
  const environmentSettingsById = new Map(
    (context?.settingsEnvironments ?? []).flatMap((environment) =>
      environment.serverConfig
        ? [[environment.environmentId, environment.serverConfig.settings] as const]
        : [],
    ),
  );
  const overridingProjects = isProjectScope ? [] : projectOverrides(context, scopedKeys);
  const renderedReset =
    unavailable || deviceReadOnly ? null : isProjectScope && scopedKeys.length > 0 ? (
      source === "project" || source === "mixed" ? (
        <SettingResetButton
          ariaLabel={
            typeof title === "string" ? gt`Reset ${{ title }} to default` : gt`Reset to default`
          }
          tooltip={gt`Reset to inherited value`}
          onClick={() => (onResetOverride ? onResetOverride() : clearOverrides(scopedKeys))}
        />
      ) : null
    ) : (
      resetAction
    );
  const inertControl = (reason: string) => <InertControl reason={reason}>{control}</InertControl>;
  const lackingPermissionMessage = () => {
    const environments = context
      ? context.connectedEnvironments
          .filter((target) => !writableIds.has(target.environmentId))
          .map((target) => target.label)
          .join(", ")
      : primaryEnvironment?.label;
    return environments
      ? gt`This connection lacks permission to change settings on ${{ environments }}.`
      : context
        ? gt`This connection lacks permission to change settings on the selected workstation.`
        : gt`This connection lacks permission to change settings on the primary workstation.`;
  };
  const renderedControl =
    unavailable && control
      ? inertControl(
          isConnected
            ? lackingPermissionMessage()
            : context
              ? onlyWorkstation
                ? gt`Reconnect ${{ environment: onlyWorkstation.label }} to change this setting.`
                : gt`Reconnect the selected workstation to change this setting.`
              : PRIMARY_SETTINGS_UNAVAILABLE_MESSAGE,
        )
      : environmentWide && control
        ? inertControl(
            onlyWorkstation
              ? gt`The same for every project. Select All projects to change it.`
              : gt`Workstation-wide setting. Select a workstation to change it.`,
          )
        : deviceReadOnly && control
          ? inertControl(gt`Saved on this device. Select All projects to change it.`)
          : control;
  const customized =
    context !== null &&
    settingKeys.some((key) =>
      context.targets.some((candidate) => {
        const environmentSettings = environmentSettingsById.get(candidate.environmentId);
        return (
          environmentSettings !== undefined &&
          isEnvironmentSettingCustomized(environmentSettings, key)
        );
      }),
    );
  const inheritance: { state: SettingInheritanceState; summary: string } = mixed
    ? { state: "mixed", summary: gt`Mixed across selected workstations` }
    : source === "project"
      ? { state: "overridden", summary: gt`Overridden for this project` }
      : source === "z3code.json"
        ? { state: "inherited", summary: gt`Inherited from the repository's z3code.json` }
        : source === "environment" && scopedKeys.length > 0
          ? {
              state: "inherited",
              summary:
                inheritedFrom === null
                  ? gt`Inherited from workstation`
                  : gt`Inherited from ${{ environment: inheritedFrom }}`,
            }
          : customized
            ? { state: "environment", summary: gt`Set on the workstation` }
            : { state: "default", summary: gt`Built-in default` };
  const renderedInheritance =
    context && serverScoped && settingKeys.length > 0 ? (
      <SettingInheritance
        state={inheritance.state}
        summary={inheritance.summary}
        targets={context.targets}
        environments={context.settingsEnvironments}
        keys={settingKeys}
        overridingProjects={overridingProjects}
        {...(canWriteSettings
          ? {
              onClearOverrides: (entries: readonly ProjectOverrideEntry[]) =>
                clearProjectOverrides(entries, scopedKeys),
            }
          : {})}
      />
    ) : null;
  const hasDetail = Boolean(description || status);

  return (
    <div
      {...rowProps}
      ref={targetRef}
      tabIndex={rowProps.tabIndex ?? -1}
      data-slot="settings-row"
      className={cn(
        "group/settings-row @container/settings-row rounded-lg px-3 py-2 outline-none",
        className,
      )}
    >
      {/* On a narrow page the description runs under the control, and a control that would squeeze
          the title takes the next line. */}
      <div className="flex min-h-7 flex-wrap content-center items-center gap-x-4 gap-y-1 @min-[32rem]/settings-row:grid @min-[32rem]/settings-row:grid-cols-[minmax(0,1fr)_fit-content(70%)] @min-[32rem]/settings-row:gap-x-8 @min-[32rem]/settings-row:gap-y-0">
        <div
          className={cn(
            "flex grow items-center gap-1",
            wide ? "min-w-0 basis-full" : "min-w-min basis-16 @min-[32rem]/settings-row:min-w-0",
          )}
        >
          <h3 className="min-w-0 text-sm font-medium text-foreground">{title}</h3>
          {renderedReset}
          {renderedInheritance ? (
            <span
              className={cn(
                "inline-flex shrink-0",
                // Values set right here explain nothing new, so their marker waits for hover or focus.
                (inheritance.state === "default" || inheritance.state === "environment") &&
                  overridingProjects.length === 0 &&
                  "opacity-0 group-hover/settings-row:opacity-100 has-focus-visible:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:pointer-events-none",
              )}
            >
              {renderedInheritance}
            </span>
          ) : null}
        </div>
        {hasDetail ? (
          <div className="order-1 min-w-0 max-w-prose basis-full space-y-0.5 text-pretty text-xs text-muted-foreground @min-[32rem]/settings-row:order-none @min-[32rem]/settings-row:col-start-1 @min-[32rem]/settings-row:mt-0.5">
            {description ? <p>{description}</p> : null}
            {status ? <div>{status}</div> : null}
          </div>
        ) : null}
        {renderedControl ? (
          <div
            className={cn(
              "ms-auto flex min-w-0 max-w-full items-center justify-end gap-2 @min-[32rem]/settings-row:order-none @min-[32rem]/settings-row:col-start-2 @min-[32rem]/settings-row:row-start-1 @min-[32rem]/settings-row:mt-0",
              wide && "order-2 mt-1 basis-full",
              hasDetail && "@min-[32rem]/settings-row:row-end-3",
            )}
          >
            {renderedControl}
          </div>
        ) : null}
      </div>
      {unavailable && children ? (
        <div inert className="opacity-50">
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
}

export function SettingResetButton({
  ariaLabel,
  tooltip,
  disabled = false,
  onClick,
}: {
  ariaLabel: string;
  tooltip?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-micro"
            variant="ghost-muted"
            aria-label={ariaLabel}
            disabled={disabled}
            onClick={(event) => {
              event.stopPropagation();
              // A reset usually unmounts this button. Keep focus beside the setting, or focus
              // recovery sends it to the area's default control and scrolls that into view.
              event.currentTarget.parentElement
                ?.closest<HTMLElement>("[tabindex]")
                ?.focus({ preventScroll: true });
              onClick();
            }}
          >
            <Undo2Icon className="size-3" />
          </Button>
        }
      />
      <TooltipPopup side="top">{tooltip ?? gt`Reset to default`}</TooltipPopup>
    </Tooltip>
  );
}

export function SettingsPageContainer({
  children,
  className,
  title,
  onBack,
  scope,
  actions,
  searchTargetFallbacks,
}: {
  children: ReactNode;
  className?: string;
  /** Replaces the page's name in the header while it shows one of its items. */
  title?: ReactNode;
  onBack?: () => void;
  /** A scope menu of the page's own, where the shared ones sit on other pages. */
  scope?: ReactNode;
  actions?: ReactNode;
  searchTargetFallbacks?: Readonly<Record<string, string | undefined>>;
}) {
  const navigate = useNavigate();
  const hash = useLocation({ select: (location) => location.hash });
  const highlightTarget = useLocation({
    select: (location) => location.state.settingsTargetHighlight !== false,
  });
  const targetId = hash.replace(/^#/, "") || null;
  const clearTargetHash = () => {
    void navigate({
      hash: "",
      replace: true,
      resetScroll: false,
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: true },
    });
  };

  return (
    <SettingsSearchTargetProvider
      targetId={targetId === null ? null : (searchTargetFallbacks?.[targetId] ?? targetId)}
      highlightTarget={highlightTarget}
      onTargetHandled={clearTargetHash}
    >
      <SettingsPageHeaderContent
        {...(title !== undefined ? { title } : {})}
        {...(onBack ? { onBack } : {})}
        scope={scope}
        actions={actions}
      />
      {/* Positioned, or hidden headings far down the page would stretch the frame around it. */}
      <div
        className="topbar-scroll-fade scrollbar-gutter-both relative flex-1 scroll-pt-8 overflow-y-auto"
        data-settings-page-scroll
      >
        <div
          className={cn(
            "mx-auto flex w-full max-w-3xl flex-col gap-8 px-3 pt-4 pb-12 md:px-6",
            className,
          )}
        >
          {children}
        </div>
      </div>
    </SettingsSearchTargetProvider>
  );
}

export function scrollToSettingsTarget(
  targetId: string,
  { highlight = true }: { readonly highlight?: boolean } = {},
): boolean {
  const target = document.getElementById(targetId);
  if (!target) return false;
  scrollAndFocusSettingsTarget(target, highlight);
  return true;
}
