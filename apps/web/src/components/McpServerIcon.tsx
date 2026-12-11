import { GlobeIcon, TerminalIcon } from "lucide-react";

import { cn } from "../lib/utils";

export function McpServerIcon({
  command = false,
  className = "size-4",
}: {
  readonly command?: boolean;
  readonly className?: string;
}) {
  const Glyph = command ? TerminalIcon : GlobeIcon;
  return <Glyph aria-hidden className={cn("shrink-0 text-muted-foreground", className)} />;
}
