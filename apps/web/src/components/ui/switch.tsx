import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

import { cn } from "~/lib/utils";
import { SWITCH_THUMB_CLASS, SWITCH_TRACK_CLASS } from "./switch-styles";

function Switch({
  className,
  size = "default",
  mixed = false,
  ...props
}: SwitchPrimitive.Root.Props & { size?: "default" | "sm"; mixed?: boolean }) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        SWITCH_TRACK_CLASS,
        "focus-ring relative cursor-pointer pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 focus-visible:inset-shadow-[0_0_0_2px_var(--background)] data-disabled:cursor-not-allowed",
        className,
      )}
      data-size={size}
      data-slot="switch"
      data-mixed={mixed ? "" : undefined}
      // Base UI overwrites aria-checked even with undefined; pass it only for mixed state.
      {...(mixed ? { "aria-checked": "mixed" as const } : {})}
      {...props}
    >
      <SwitchPrimitive.Thumb className={SWITCH_THUMB_CLASS} data-slot="switch-thumb" />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
