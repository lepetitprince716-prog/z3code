import { type CSSProperties, memo } from "react";

import {
  normalizeProviderAccentColor,
  providerAccentForegroundColor,
  providerInstanceGlyphs,
  providerInstanceInitials,
} from "@t3tools/client-runtime/state/provider-instance-display";

import { ProviderDriverKind } from "@t3tools/contracts";
import {
  AnthropicIcon,
  AntigravityIcon,
  ClaudeAI,
  Icon,
  OllamaIcon,
  OpenAI,
  OpenRouterIcon,
} from "../Icons";

import { cn } from "~/lib/utils";
import { providerClients } from "../settings/providerDriverMeta";
import { ProviderPackageIcon } from "./ProviderPackageIcon";

const PROVIDER_ICON_BY_PROVIDER: Partial<Record<ProviderDriverKind, Icon>> = {
  [ProviderDriverKind.make("codex")]: OpenAI,
  [ProviderDriverKind.make("claudeAgent")]: ClaudeAI,
  [ProviderDriverKind.make("antigravity")]: AntigravityIcon,
  // Text generators, by the service they reach (see textGeneratorBrand).
  [ProviderDriverKind.make("openai")]: OpenAI,
  [ProviderDriverKind.make("anthropic")]: AnthropicIcon,
  [ProviderDriverKind.make("openrouter")]: OpenRouterIcon,
  [ProviderDriverKind.make("ollama")]: OllamaIcon,
};

const PROVIDER_TEXT_COLOR_BY_PROVIDER: Partial<Record<ProviderDriverKind, string>> = {
  [ProviderDriverKind.make("codex")]: "text-black dark:text-white",
  [ProviderDriverKind.make("claudeAgent")]: "text-[#d97757]",
  [ProviderDriverKind.make("antigravity")]: "text-[#5b87bf]",
  [ProviderDriverKind.make("openai")]: "text-black dark:text-white",
  [ProviderDriverKind.make("anthropic")]: "text-black dark:text-white",
  [ProviderDriverKind.make("openrouter")]: "text-black dark:text-white",
  [ProviderDriverKind.make("ollama")]: "text-black dark:text-white",
};

export function providerTextColor(driverKind: ProviderDriverKind): {
  readonly className?: string;
  readonly style?: CSSProperties;
} {
  const icon = providerClients.get(driverKind)?.icon;
  if (icon) {
    return {
      className: "text-(--icon-light) dark:text-(--icon-dark)",
      style: { "--icon-light": icon.fill.light, "--icon-dark": icon.fill.dark } as CSSProperties,
    };
  }
  const className = PROVIDER_TEXT_COLOR_BY_PROVIDER[driverKind];
  return className ? { className } : {};
}

// No orange, red or green: the interface keeps those for state.
const INSTANCE_DOT_COLORS = ["#3b7ddd", "#8b5cf6", "#0d9488", "#c0439c", "#64748b", "#a16207"];

/** Stable per name, so two instances of one provider look apart before the user picks colours. */
function instanceDotColor(displayName: string): string {
  let hash = 0;
  for (const character of displayName) hash = (hash * 31 + character.codePointAt(0)!) >>> 0;
  return INSTANCE_DOT_COLORS[hash % INSTANCE_DOT_COLORS.length]!;
}

/** A provider's mark. An endpoint or agent without a brand of its own shows its first letter. */
export const ProviderInstanceIcon = memo(function ProviderInstanceIcon(props: {
  driverKind: ProviderDriverKind;
  displayName: string;
  accentColor?: string | undefined;
  /** Adds the dot that tells instances of one provider apart. Show the name beside it. */
  showBadge?: boolean;
  size?: "default" | "compact";
  className?: string;
  iconClassName?: string;
}) {
  const client = providerClients.get(props.driverKind);
  const packageIcon =
    props.driverKind === "acpRegistry" && props.displayName !== client?.label
      ? undefined
      : client?.icon;
  const Icon = PROVIDER_ICON_BY_PROVIDER[props.driverKind];
  const accentColor = normalizeProviderAccentColor(props.accentColor);
  const hasMark = packageIcon !== undefined || Icon !== undefined;
  const dotColor =
    hasMark && props.showBadge ? (accentColor ?? instanceDotColor(props.displayName)) : null;
  const iconClassName = cn(
    "size-5 shrink-0",
    props.size === "compact" && "size-3.5",
    // Cut out of the mark, so the dot needs no ring in the colour of whatever is behind it.
    dotColor &&
      "[mask-image:radial-gradient(circle_at_calc(100%-2px)_calc(100%-2px),transparent_4.5px,black_5px)]",
    props.iconClassName,
  );
  const letters = hasMark
    ? []
    : providerInstanceGlyphs(providerInstanceInitials(props.displayName));

  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center", props.className)}
      data-provider-accent-color={accentColor}
      aria-hidden
    >
      <span className="relative inline-flex">
        {packageIcon ? (
          <ProviderPackageIcon icon={packageIcon} className={iconClassName} />
        ) : Icon ? (
          <Icon className={iconClassName} />
        ) : (
          <span
            className={cn(
              "@container flex items-center justify-center rounded-sm text-2xs leading-none font-semibold",
              accentColor
                ? "bg-(--provider-accent) text-(--provider-accent-foreground)"
                : "bg-foreground/10 text-foreground",
              iconClassName,
            )}
            style={
              accentColor
                ? ({
                    "--provider-accent": accentColor,
                    "--provider-accent-foreground": providerAccentForegroundColor(accentColor),
                  } as CSSProperties)
                : undefined
            }
          >
            {letters[0]}
            <span className="hidden @min-[1.5rem]:inline">{letters[1]}</span>
          </span>
        )}
        {dotColor ? (
          <span
            className="pointer-events-none absolute -right-px -bottom-px size-1.5 rounded-full"
            style={{ background: dotColor }}
          />
        ) : null}
      </span>
    </span>
  );
});
