import type { ComponentProps } from "react";

import { cn } from "../../lib/utils";

/** The one surface settings rows sit on. */
export function SettingsGroup({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="settings-group"
      {...props}
      className={cn("rounded-xl bg-muted p-1 text-foreground", className)}
    />
  );
}
