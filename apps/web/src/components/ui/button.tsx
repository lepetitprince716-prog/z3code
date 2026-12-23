import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "~/lib/utils";

// A filled control's own colour can sit close to the ring's, so a gap in the page colour keeps
// the two apart.
const FILLED_FOCUS_GAP = "focus-visible:inset-shadow-[0_0_0_2px_var(--background)]";

const buttonVariants = cva(
  "focus-ring [--control-icon-color:currentColor] [&_svg]:-mx-0.5 relative inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-transparent font-medium text-sm transition-colors [&:active:not([aria-haspopup]):not([aria-disabled=true])]:opacity-80 pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 disabled:pointer-events-none disabled:opacity-64 aria-disabled:cursor-not-allowed aria-disabled:opacity-64 [&_svg:not([class*='text-'])]:text-[var(--control-icon-color)] [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    defaultVariants: {
      size: "default",
      variant: "default",
    },
    variants: {
      size: {
        compact:
          "h-7 gap-1.5 rounded-md px-[calc(--spacing(2)-1px)] text-xs [&_svg:not([class*='size-'])]:size-3.5",
        default: "h-10 px-[calc(--spacing(3)-1px)] sm:h-8",
        // Opens a picker where a form would have an Input, whose size and text it shares.
        field:
          "h-10 w-full justify-between px-[calc(--spacing(3)-1px)] text-base sm:h-8 sm:text-sm pointer-coarse:text-base",
        icon: "size-10 sm:size-8",
        round: "h-10 rounded-full px-4 sm:h-8 sm:px-3 pointer-coarse:h-10 pointer-coarse:px-4",
        "icon-round": "size-10 rounded-full sm:size-8 pointer-coarse:size-10",
        "icon-touch":
          "h-auto min-h-11 w-11 sm:min-h-8 sm:w-8 pointer-coarse:min-h-10 pointer-coarse:w-10",
        "icon-micro": "size-5 rounded-sm [&_svg:not([class*='size-'])]:size-3",
        "icon-tiny": "size-4 rounded-sm [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-9 sm:size-7",
        "icon-xs":
          "size-7 rounded-md sm:size-6 not-in-data-[slot=input-group]:sm:[&_svg:not([class*='size-'])]:size-3.5",
        micro:
          "h-5 gap-1.5 rounded-sm px-[calc(--spacing(1.5)-1px)] text-2xs [&_svg:not([class*='size-'])]:size-3",
        "multiline-touch":
          "min-h-11 px-[calc(--spacing(3)-1px)] py-[calc(--spacing(1.5)-1px)] whitespace-normal sm:min-h-8 pointer-coarse:min-h-10",
        sm: "h-9 gap-1.5 px-[calc(--spacing(2.5)-1px)] sm:h-7",
        "sm-multiline":
          "min-h-9 gap-1.5 px-[calc(--spacing(2.5)-1px)] py-[calc(--spacing(1)-1px)] whitespace-normal sm:min-h-7",
        xs: "h-7 gap-1.5 rounded-md px-[calc(--spacing(2)-1px)] sm:h-6 sm:text-xs [&_svg:not([class*='size-'])]:size-3.5",
      },
      variant: {
        default: `bg-primary text-primary-foreground [:hover,[data-pressed]]:bg-primary/90 ${FILLED_FOCUS_GAP}`,
        destructive: `bg-destructive-fill text-white [:hover,[data-pressed]]:bg-destructive-fill/90 ${FILLED_FOCUS_GAP}`,
        "destructive-outline":
          "border-input not-dark:bg-background text-destructive-foreground [:hover,[data-pressed]]:bg-error-surface",
        ghost:
          "[--control-icon-color:var(--contrast-muted-foreground)] text-foreground [:hover,[data-pressed]]:bg-accent",
        "ghost-muted":
          "text-muted-foreground [:hover,[data-pressed]]:bg-accent [:hover,[data-pressed]]:text-foreground",
        "ghost-destructive":
          "text-muted-foreground [:hover,[data-pressed]]:bg-error-surface [:hover,[data-pressed]]:text-destructive-foreground",
        "ghost-warning": "text-warning-foreground [:hover,[data-pressed]]:bg-warning-surface",
        // Floats over the conversation, so it carries its own surface.
        floating:
          "surface-glass [--control-icon-color:var(--contrast-muted-foreground)] rounded-full border-input text-foreground [:hover,[data-pressed]]:border-secondary-label",
        link: "underline-offset-4 [:hover,[data-pressed]]:underline",
        "media-close":
          "bg-black/65 text-white [:hover,[data-pressed]]:bg-black/80 focus-visible:outline-white",
        "media-navigation":
          "absolute top-1/2 z-20 -translate-y-1/2 text-white/90 [:hover,[data-pressed]]:bg-white/10 [:hover,[data-pressed]]:text-white focus-visible:outline-white",
        outline:
          "[--control-icon-color:var(--contrast-muted-foreground)] border-input not-dark:bg-background text-foreground [:hover,[data-pressed]]:bg-accent",
        overlay: "bg-black/70 text-white/80 [:hover,[data-pressed]]:bg-black/90",
        secondary:
          "bg-secondary text-secondary-foreground [:hover,[data-pressed]]:bg-[color-mix(in_srgb,var(--secondary),var(--foreground)_6%)]",
        "warning-outline":
          "bg-warning-surface text-warning-foreground [:hover,[data-pressed]]:bg-warning/20",
      },
    },
  },
);

type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;
type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>["size"]>;

interface ButtonProps extends useRender.ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

function Button({ className, variant, size, render, ...props }: ButtonProps) {
  const typeValue: React.ButtonHTMLAttributes<HTMLButtonElement>["type"] = render
    ? undefined
    : "button";

  const defaultProps = {
    className: cn(buttonVariants({ className, size, variant })),
    "data-slot": "button",
    type: typeValue,
  };

  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(defaultProps, props),
    render,
  });
}

export { Button, buttonVariants, type ButtonSize, type ButtonVariant };

const inlineButtonVariants = cva(
  "focus-ring inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-sm font-medium underline-offset-2 transition-colors [text-align:var(--inline-button-text-align,center)] [white-space:var(--inline-button-white-space,nowrap)] hover:underline disabled:pointer-events-none disabled:opacity-64",
  {
    defaultVariants: { tone: "default" },
    variants: {
      touchTarget: {
        padded: "pointer-coarse:min-h-11 pointer-coarse:px-1.5",
      },
      tone: {
        default: "text-foreground",
        muted: "text-muted-foreground hover:text-foreground",
        meta: "font-normal text-secondary-label no-underline! hover:text-foreground data-popup-open:text-foreground",
        destructive: "text-destructive-foreground",
        picker:
          "gap-1 text-foreground decoration-from-font underline-offset-4 data-popup-open:underline",
      },
    },
  },
);

export function InlineButton({
  className,
  tone,
  touchTarget,
  render,
  ...props
}: useRender.ComponentProps<"button"> & VariantProps<typeof inlineButtonVariants>) {
  const defaultProps = {
    className: cn(inlineButtonVariants({ tone, touchTarget }), className),
    "data-slot": "inline-button",
    type: render ? undefined : ("button" as const),
  };
  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(defaultProps, props),
    render,
  });
}
