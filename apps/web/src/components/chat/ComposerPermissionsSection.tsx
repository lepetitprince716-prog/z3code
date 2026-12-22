import type { RuntimeMode } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { use, useId } from "react";

import {
  RuntimeModeLimitsTargetContext,
  useProviderRuntimeModeLimits,
} from "~/state/runtimeModeLimits";
import {
  MenuGroupLabel,
  MenuGroup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
} from "../ui/menu";
import type { RuntimeModeOption } from "./ComposerFooterControls";

/**
 * The permission modes, one row each. Every row is a real menu radio item, so arrow keys reach it
 * from the rest of the menu and a pick closes the menu. Lives inside a Menu: the new-thread strip,
 * the permissions chip, the model picker or the overflow menu.
 */
export function ComposerPermissionsSection(props: {
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const descriptionId = useId();
  // Mounted only while a picker is open, so this asks the server again each time one opens.
  useProviderRuntimeModeLimits(use(RuntimeModeLimitsTargetContext), "picker");
  return (
    <MenuGroup data-composer-permissions className="sm:w-80">
      <MenuGroupLabel>
        <T>Permissions</T>
      </MenuGroupLabel>
      <MenuRadioGroup
        aria-label={gt`Permissions`}
        value={props.runtimeMode}
        onValueChange={(value: RuntimeMode) => {
          if (value !== props.runtimeMode) props.onRuntimeModeChange(value);
        }}
        // Left and Right step through the modes too, as they do through the picker's other choices.
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          const items = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
          );
          const index = items.findIndex((item) => item === document.activeElement);
          const next = items[index + (event.key === "ArrowRight" ? 1 : -1)];
          if (index < 0 || !next) return;
          event.preventDefault();
          event.stopPropagation();
          next.focus();
        }}
      >
        {props.runtimeModeOptions.map((option) => {
          const OptionIcon = option.icon;
          return (
            <MenuRadioItem
              key={option.mode}
              value={option.mode}
              disabled={option.disabledReason !== undefined}
              label={option.label}
              aria-label={option.label}
              aria-describedby={`${descriptionId}-${option.mode}`}
              closeOnClick
            >
              <span className="flex items-center gap-2.5 py-0.5">
                <OptionIcon aria-hidden="true" className="size-4 text-muted-foreground" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span>{option.label}</span>
                  <span
                    id={`${descriptionId}-${option.mode}`}
                    className="text-muted-foreground text-xs"
                  >
                    {option.disabledReason ?? option.description}
                  </span>
                </span>
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
          );
        })}
      </MenuRadioGroup>
    </MenuGroup>
  );
}
