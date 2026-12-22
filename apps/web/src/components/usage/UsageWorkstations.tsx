import { useAtomValue } from "@effect/atom-react";
import { USAGE_CONTRACT_VERSION, type EnvironmentId } from "@t3tools/contracts";
import {
  updatingProvidersLabel,
  usageEnvironmentProgress,
} from "@t3tools/client-runtime/state/usage-progress";
import { isCompatibleUsageContractVersion } from "@t3tools/shared/usageMerge";
import { ChevronDownIcon } from "lucide-react";
import { T, useGT, useMessages, plural, part } from "gt-react";
import { Fragment, useState } from "react";

import {
  handleHighlightedPinKeyDown,
  isPinnedSectionBoundary,
  useSetEnvironmentPinned,
} from "../../hooks/useEnvironmentPin";
import { useOrderWhileOpen } from "../../hooks/useOrderWhileOpen";
import { shortcutLabelForCommand } from "../../keybindings";
import { primaryServerKeybindingsAtom } from "../../state/server";
import type { EnvironmentUsageStatus } from "../../state/usage";
import { ProjectPinButton } from "../ProjectPinButton";
import { InlineButton } from "../ui/button";
import { Menu, MenuCheckboxItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { PROVIDER_PRESENTATION } from "./usageProviders";

/** Which workstations the page counts. Only drawn when there is a choice. */
export function UsageWorkstations({
  environments,
  selectedEnvironmentIds,
  onSelectionChange,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly onSelectionChange: (ids: ReadonlySet<EnvironmentId> | null) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [menuOpen, setMenuOpen] = useState(false);
  const setEnvironmentPinned = useSetEnvironmentPinned();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const pinShortcutLabel = shortcutLabelForCommand(keybindings, "thread.pin");
  const ordered = useOrderWhileOpen(
    environments,
    (environment) => environment.environmentId,
    menuOpen,
  );
  if (environments.length < 2) return null;
  const isSelected = (environment: EnvironmentUsageStatus) =>
    selectedEnvironmentIds === null || selectedEnvironmentIds.has(environment.environmentId);
  const selected = environments.filter(isSelected);
  const status = (environment: EnvironmentUsageStatus) => {
    const progress = usageEnvironmentProgress(environment);
    if (environment.error !== null) return gt`Unavailable`;
    if (
      environment.summary !== null &&
      !isCompatibleUsageContractVersion(environment.summary.contractVersion, USAGE_CONTRACT_VERSION)
    ) {
      return gt`Update required`;
    }
    if (!environment.isConnected) return gt`Connecting…`;
    if (progress.phase === "loading") return gt`Scanning…`;
    if (progress.phase === "stale") return gt`Refreshing…`;
    if (progress.phase === "partway") {
      return updatingProvidersLabel(
        progress.providers,
        (provider) => PROVIDER_PRESENTATION[provider].label,
        m,
      );
    }
    return null;
  };

  return (
    <Menu open={menuOpen} onOpenChange={setMenuOpen}>
      <MenuTrigger render={<InlineButton tone="picker" />} className="min-w-0">
        <span className="truncate text-sm">
          {selectedEnvironmentIds === null
            ? gt`All workstations`
            : selected.length === 1
              ? selected[0]!.label
              : gt`${plural(
                  { count: selected.length },
                  {
                    one: part`${{ count: selected.length }} workstation`,
                    other: part`${{ count: selected.length }} workstations`,
                  },
                )}`}
        </span>
        <ChevronDownIcon className="size-3.5 shrink-0 text-secondary-label" aria-hidden />
      </MenuTrigger>
      <MenuPopup
        align="start"
        onKeyDown={(event) =>
          handleHighlightedPinKeyDown(
            event,
            keybindings,
            ordered,
            (environment) => environment.environmentId,
            (environment) => setEnvironmentPinned(environment.environmentId, !environment.pinned),
          )
        }
      >
        <MenuCheckboxItem
          checked={selectedEnvironmentIds === null}
          closeOnClick={false}
          onCheckedChange={(checked) => onSelectionChange(checked ? null : new Set())}
        >
          <T>All workstations</T>
        </MenuCheckboxItem>
        <MenuSeparator />
        {ordered.map((environment, index) => (
          <Fragment key={environment.environmentId}>
            {isPinnedSectionBoundary(ordered, index, (candidate) => candidate.pinned) ? (
              <MenuSeparator />
            ) : null}
            <MenuCheckboxItem
              data-pin-item-id={environment.environmentId}
              checked={isSelected(environment)}
              closeOnClick={false}
              onCheckedChange={(checked) => {
                const next = new Set(selected.map((entry) => entry.environmentId));
                if (checked) next.add(environment.environmentId);
                else next.delete(environment.environmentId);
                onSelectionChange(next.size === environments.length ? null : next);
              }}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{environment.label}</span>
                <span className="shrink-0 text-xs text-secondary-label">{status(environment)}</span>
                <ProjectPinButton
                  name={environment.label}
                  pinned={environment.pinned}
                  shortcutLabel={pinShortcutLabel}
                  onToggle={() =>
                    setEnvironmentPinned(environment.environmentId, !environment.pinned)
                  }
                />
              </span>
            </MenuCheckboxItem>
          </Fragment>
        ))}
      </MenuPopup>
    </Menu>
  );
}
