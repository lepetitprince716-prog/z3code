import { useAtomValue } from "@effect/atom-react";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts";
import { fileDisplayName } from "@t3tools/shared/path";
import { CheckIcon, ChevronDownIcon, FolderIcon, LayersIcon } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { T, useGT, useMessages } from "gt-react";

import {
  handleHighlightedPinKeyDown,
  isPinnedSectionBoundary,
  useSetEnvironmentPinned,
} from "../../hooks/useEnvironmentPin";
import { useOrderWhileOpen } from "../../hooks/useOrderWhileOpen";
import { shortcutLabelForCommand } from "../../keybindings";
import { cn } from "../../lib/utils";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useEnvironments, type EnvironmentPresentation } from "../../state/environments";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { ProjectFavicon } from "../ProjectFavicon";
import { ProjectPinButton } from "../ProjectPinButton";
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
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { PickerRowContent } from "../ui/picker-row-content";
import { useOptionalSettingsScope } from "./SettingsScopeContext";
import { PROJECTS_SETTINGS_PATH } from "./settingsScopeNavigation";
import { resolveSettingsScope, type SettingsScopeSearch } from "./settingsScope";
import {
  ALL_CHECKOUTS_VALUE,
  ALL_ENVIRONMENTS_VALUE,
  ALL_PROJECTS_VALUE,
  environmentAxisValue,
  projectAxisValue,
  projectScopeMenuGroups,
  selectCheckoutAxis,
  selectEnvironmentAxis,
  selectProjectAxis,
  settingsScopeCheckoutChoices,
  settingsScopeCheckoutLabel,
  settingsScopeEnvironmentAddress,
  settingsScopeEnvironmentLabel,
  settingsScopeEnvironmentLabels,
  settingsScopeProjectMachines,
} from "./settingsScopeAxis";

export const SETTINGS_DEVICE_ONLY_PATHS: ReadonlySet<string> = new Set([
  "/settings/general",
  "/settings/appearance",
  "/settings/chat",
  "/settings/connections",
  // Access picks its environment on the page itself.
  "/settings/access",
  "/settings/about",
  "/settings/open-source-licenses",
]);

/** Nothing on these pages can differ between projects, so they ignore a chosen one. */
export const SETTINGS_WORKSTATION_PATHS: ReadonlySet<string> = new Set([
  "/settings/keybindings",
  "/settings/tasks",
  "/settings/network",
  "/settings/diagnostics",
  "/settings/labs",
]);

interface SettingsScopeMenuProps {
  readonly value: SettingsScopeSearch;
  readonly groups: readonly SidebarProjectSnapshot[];
  readonly environments: readonly EnvironmentPresentation[];
  readonly singleEnvironment: boolean;
  readonly onChange: (next: SettingsScopeSearch) => void;
}

/** Where the header has room for the menus between a title and two actions. Three never have it. */
const BESIDE_TITLE_CLASS_NAME = {
  1: "md:@min-[40rem]/settings-header:order-none md:@min-[40rem]/settings-header:m-0 md:@min-[40rem]/settings-header:max-w-max md:@min-[40rem]/settings-header:flex-nowrap md:@min-[40rem]/settings-header:basis-0 md:@min-[40rem]/settings-header:p-0",
  2: "md:@min-[48rem]/settings-header:order-none md:@min-[48rem]/settings-header:m-0 md:@min-[48rem]/settings-header:max-w-max md:@min-[48rem]/settings-header:flex-nowrap md:@min-[48rem]/settings-header:basis-0 md:@min-[48rem]/settings-header:p-0",
  3: "",
} as const;

/** Beside the title where the header has room for the menus, on a line of its own elsewhere. */
export function SettingsScopeRow({
  menus,
  children,
}: {
  readonly menus: keyof typeof BESIDE_TITLE_CLASS_NAME;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={cn(
        // It grows before the title does, so a menu is cut only once the title has no room to give.
        "order-last flex min-w-0 grow-9999 basis-full flex-wrap items-center gap-1 pb-1 max-md:px-2.5 md:-ms-2.5",
        BESIDE_TITLE_CLASS_NAME[menus],
      )}
    >
      {children}
    </div>
  );
}

/** The scope menus of the page, each only when it offers a choice. */
export function SettingsScopeMenus({ pathname }: { pathname: string }) {
  const scope = useOptionalSettingsScope();
  const { environments } = useEnvironments();
  if (scope === null || SETTINGS_DEVICE_ONLY_PATHS.has(pathname)) return null;
  const { search, groups } = scope;
  const props: SettingsScopeMenuProps = {
    value: search,
    singleEnvironment: scope.singleEnvironment,
    groups,
    environments,
    onChange: scope.selectScope,
  };
  const group = groups.find((candidate) => candidate.projectKey === search.project);
  const hasCheckouts =
    group !== undefined && settingsScopeCheckoutChoices(group, search).length > 0;
  // The Projects page is itself the list to choose from.
  const showsProject =
    pathname !== PROJECTS_SETTINGS_PATH &&
    !SETTINGS_WORKSTATION_PATHS.has(pathname) &&
    (search.project !== undefined || groups.length > 0);
  const showsEnvironment =
    environments.length > 1 ||
    (search.machine !== undefined &&
      !environments.some((environment) => environment.environmentId === search.machine));
  const menus = [showsProject, showsEnvironment, hasCheckouts].filter(Boolean).length;
  if (menus !== 1 && menus !== 2 && menus !== 3) return null;
  return (
    <SettingsScopeRow menus={menus}>
      {showsProject ? <ProjectScopeMenu {...props} /> : null}
      {showsEnvironment ? <EnvironmentScopeMenu {...props} /> : null}
      {hasCheckouts ? <CheckoutScopeMenu {...props} /> : null}
    </SettingsScopeRow>
  );
}

interface ScopeOption {
  value: string;
  label: string;
  secondary?: string;
  icon?: ReactNode;
  offline?: boolean;
  pin?: {
    readonly name: string;
    readonly pinned: boolean;
    readonly onToggle: () => void;
  };
}

function ScopeOptionLabel({
  option,
  pinShortcutLabel,
}: {
  option: ScopeOption;
  pinShortcutLabel: string | null;
}) {
  return (
    <>
      <PickerRowContent
        icon={option.icon}
        title={<span className="truncate">{option.label}</span>}
        description={
          option.secondary ? (
            <span className="truncate text-xs text-muted-foreground">{option.secondary}</span>
          ) : null
        }
      />
      {option.offline ? (
        <span className="shrink-0 text-xs text-muted-foreground">
          <T>Offline</T>
        </span>
      ) : null}
      {option.pin ? (
        <ProjectPinButton
          name={option.pin.name}
          pinned={option.pin.pinned}
          shortcutLabel={pinShortcutLabel}
          onToggle={option.pin.onToggle}
        />
      ) : null}
    </>
  );
}

function ScopeMenu({
  ariaLabel,
  icon,
  label,
  value,
  options,
  allOption,
  searchLabel,
  onChange,
}: {
  ariaLabel: string;
  icon: ReactNode;
  label: string;
  value: string;
  options: ScopeOption[];
  allOption: ScopeOption | null;
  searchLabel: string;
  onChange: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const pinShortcutLabel = shortcutLabelForCommand(keybindings, "thread.pin");
  const orderedOptions = useOrderWhileOpen(options, (option) => option.value, open);
  const Trigger = orderedOptions.length > 6 ? ComboboxTrigger : MenuTrigger;
  const trigger = (
    <Trigger
      aria-label={`${ariaLabel}: ${label}`}
      render={<Button variant="ghost-muted" size="sm" />}
      className="min-w-0 max-w-56 shrink"
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
      <ChevronDownIcon aria-hidden className="size-3.5 shrink-0" />
    </Trigger>
  );
  const choices = allOption ? [allOption, ...orderedOptions] : orderedOptions;
  if (orderedOptions.length > 6) {
    const needle = query.trim().normalize("NFD").toLowerCase();
    const filteredItems = choices.filter((option) =>
      `${option.label} ${option.secondary ?? ""} ${option.value}`
        .normalize("NFD")
        .toLowerCase()
        .includes(needle),
    );
    return (
      <Combobox
        items={choices}
        filteredItems={filteredItems}
        filter={null}
        autoHighlight
        open={open}
        itemToStringLabel={(option) => option.label}
        isItemEqualToValue={(a, b) => a.value === b.value}
        value={choices.find((option) => option.value === value) ?? null}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) setQuery("");
        }}
        onValueChange={(option) => {
          if (option) onChange(option.value);
        }}
      >
        {trigger}
        <ComboboxPopup
          align="start"
          className="w-80"
          onKeyDown={(event) =>
            handleHighlightedPinKeyDown(
              event,
              keybindings,
              orderedOptions,
              (option) => option.value,
              (option) => option.pin?.onToggle(),
            )
          }
        >
          <ComboboxSearchInput
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <ComboboxEmpty>
            <T>No matches found.</T>
          </ComboboxEmpty>
          <ComboboxList>
            {(option: ScopeOption) => {
              const optionIndex =
                needle.length === 0
                  ? orderedOptions.findIndex((candidate) => candidate.value === option.value)
                  : -1;
              const showPinnedBreak =
                optionIndex > 0 &&
                isPinnedSectionBoundary(
                  orderedOptions,
                  optionIndex,
                  (candidate) => candidate.pin?.pinned === true,
                );
              return (
                <Fragment key={option.value}>
                  {showPinnedBreak ? (
                    <div aria-hidden="true" className="mx-2 my-1 h-px bg-border" />
                  ) : null}
                  <ComboboxItem
                    value={option}
                    data-pin-item-id={option.pin ? option.value : undefined}
                  >
                    <ScopeOptionLabel option={option} pinShortcutLabel={pinShortcutLabel} />
                    {option.value === value ? (
                      <CheckIcon aria-hidden className="size-3.5 shrink-0" />
                    ) : null}
                  </ComboboxItem>
                </Fragment>
              );
            }}
          </ComboboxList>
        </ComboboxPopup>
      </Combobox>
    );
  }
  return (
    <Menu open={open} onOpenChange={setOpen}>
      {trigger}
      <MenuPopup
        align="start"
        onKeyDown={(event) =>
          handleHighlightedPinKeyDown(
            event,
            keybindings,
            orderedOptions,
            (option) => option.value,
            (option) => option.pin?.onToggle(),
          )
        }
      >
        <div className="w-72 phone:w-full">
          <MenuRadioGroup
            value={value}
            onValueChange={(next) => {
              if (typeof next === "string") onChange(next);
            }}
          >
            {choices.map((option, index) => {
              const optionIndex = allOption ? index - 1 : index;
              const showPinnedBreak =
                optionIndex > 0 &&
                isPinnedSectionBoundary(
                  orderedOptions,
                  optionIndex,
                  (candidate) => candidate.pin?.pinned === true,
                );
              return (
                <Fragment key={option.value}>
                  {showPinnedBreak ? <MenuSeparator /> : null}
                  <MenuRadioItem
                    value={option.value}
                    data-pin-item-id={option.pin ? option.value : undefined}
                    closeOnClick
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <ScopeOptionLabel option={option} pinShortcutLabel={pinShortcutLabel} />
                    </span>
                  </MenuRadioItem>
                  {index === 0 && allOption ? <MenuSeparator /> : null}
                </Fragment>
              );
            })}
          </MenuRadioGroup>
        </div>
      </MenuPopup>
    </Menu>
  );
}

/** The compact workstation menu of a page header. */
export function EnvironmentMenu({
  ariaLabel,
  value,
  missingLabel,
  environments,
  options = environments,
  allOption = null,
  onChange,
}: {
  readonly ariaLabel: string;
  readonly value: string;
  /** What the menu reads while `value` names none of the environments. */
  readonly missingLabel: string;
  readonly environments: readonly EnvironmentPresentation[];
  /** The environments to offer, when not all of them. */
  readonly options?: readonly EnvironmentPresentation[];
  readonly allOption?: ScopeOption | null;
  readonly onChange: (next: string) => void;
}) {
  const gt = useGT();
  const setEnvironmentPinned = useSetEnvironmentPinned();
  const selected = environments.find((environment) => environment.environmentId === value);
  return (
    <ScopeMenu
      ariaLabel={ariaLabel}
      icon={
        selected ? (
          <EnvironmentMachineIcon
            aria-hidden
            kind={resolveEnvironmentMachineKind(selected.serverConfig)}
            className="size-3.5 shrink-0"
          />
        ) : null
      }
      label={selected ? settingsScopeEnvironmentLabel(selected, environments) : missingLabel}
      value={value}
      onChange={onChange}
      searchLabel={gt`Search workstations`}
      allOption={allOption}
      options={options.map((environment) => {
        const { primary, secondary } = settingsScopeEnvironmentLabels(environment, environments);
        return {
          value: environment.environmentId,
          label: primary,
          secondary:
            environments.length <= 1
              ? ""
              : secondary || settingsScopeEnvironmentAddress(environment),
          icon: (
            <EnvironmentMachineIcon
              aria-hidden
              kind={resolveEnvironmentMachineKind(environment.serverConfig)}
              className="size-3.5 shrink-0"
            />
          ),
          offline: environment.connection.phase !== "connected",
          pin: {
            name: primary,
            pinned: environment.pinned,
            onToggle: () => setEnvironmentPinned(environment.environmentId, !environment.pinned),
          },
        };
      })}
    />
  );
}

function EnvironmentScopeMenu({
  value,
  groups,
  environments,
  onChange,
  singleEnvironment,
}: SettingsScopeMenuProps) {
  const messages = useMessages();
  const gt = useGT();
  const resolved = resolveSettingsScope(value, groups, environments, messages);
  const environmentValue = environmentAxisValue(
    value,
    resolved.kind === "checkout" ? resolved.environmentId : null,
  );
  const project = groups.find((group) => group.projectKey === value.project);
  const memberEnvironmentIds = project
    ? new Set(project.memberProjects.map((member) => member.environmentId))
    : null;
  return (
    <EnvironmentMenu
      ariaLabel={gt`Workstation scope`}
      value={environmentValue}
      missingLabel={
        environmentValue !== ALL_ENVIRONMENTS_VALUE
          ? gt`Unavailable workstation`
          : singleEnvironment
            ? gt`No workstations`
            : gt`All workstations`
      }
      environments={environments}
      options={
        memberEnvironmentIds
          ? environments.filter((environment) =>
              memberEnvironmentIds.has(environment.environmentId),
            )
          : environments
      }
      allOption={
        singleEnvironment
          ? null
          : {
              value: ALL_ENVIRONMENTS_VALUE,
              label: gt`All workstations`,
              icon: <LayersIcon aria-hidden className="size-3.5 shrink-0" />,
            }
      }
      onChange={(next) => onChange(selectEnvironmentAxis(value, next))}
    />
  );
}

function CheckoutScopeMenu({ value, groups, onChange }: SettingsScopeMenuProps) {
  const gt = useGT();
  const group = groups.find((candidate) => candidate.projectKey === value.project);
  const checkouts = group ? settingsScopeCheckoutChoices(group, value) : [];
  if (checkouts.length === 0) return null;
  const selected = checkouts.find((member) => member.physicalProjectKey === value.checkout);
  return (
    <ScopeMenu
      ariaLabel={gt`Checkout scope`}
      icon={<FolderIcon aria-hidden className="size-3.5 shrink-0" />}
      label={
        selected
          ? settingsScopeCheckoutLabel(selected, checkouts)
          : value.checkout
            ? gt`Unavailable checkout`
            : gt`All checkouts`
      }
      value={value.checkout ?? ALL_CHECKOUTS_VALUE}
      onChange={(next) =>
        onChange(
          selectCheckoutAxis(
            value,
            checkouts.find((member) => member.physicalProjectKey === next) ?? null,
          ),
        )
      }
      searchLabel={gt`Search checkouts`}
      allOption={{ value: ALL_CHECKOUTS_VALUE, label: gt`All checkouts` }}
      options={checkouts.map((member) => ({
        value: member.physicalProjectKey,
        label: fileDisplayName(member.workspaceRoot),
        secondary: member.workspaceRoot,
      }))}
    />
  );
}

function ProjectScopeMenu({ value, groups, environments, onChange }: SettingsScopeMenuProps) {
  const gt = useGT();
  const selected = groups.find((group) => group.projectKey === value.project);
  const projects = projectScopeMenuGroups(groups, value).map((group) => ({
    group,
    machines: settingsScopeProjectMachines(group, environments, true).join(", "),
  }));
  return (
    <ScopeMenu
      ariaLabel={gt`Project scope`}
      icon={selected ? <ProjectFavicon project={selected} className="size-3.5 shrink-0" /> : null}
      label={selected?.displayName ?? (value.project ? gt`Unavailable project` : gt`All projects`)}
      value={projectAxisValue(value)}
      onChange={(next) => onChange(selectProjectAxis(value, next))}
      searchLabel={gt`Search projects`}
      allOption={{ value: ALL_PROJECTS_VALUE, label: gt`All projects` }}
      options={projects.map(({ group, machines }) => {
        const sameName = projects.filter(
          (other) =>
            other.group.projectKey !== group.projectKey &&
            other.group.displayName === group.displayName,
        );
        const location =
          sameName.length === 0
            ? environments.length > 1
              ? group.workspaceRoot
              : ""
            : sameName.some((other) => other.machines === machines)
              ? `${machines} · ${group.workspaceRoot}`
              : machines;
        return {
          value: group.projectKey,
          label: group.displayName,
          secondary: group.archived
            ? [gt({ context: "project state" })`Archived`, location].filter(Boolean).join(" · ")
            : location,
          icon: <ProjectFavicon project={group} className="size-3.5 shrink-0" />,
        };
      })}
    />
  );
}
