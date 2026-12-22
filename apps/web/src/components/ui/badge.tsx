import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "~/lib/utils";

const badgeVariants = cva(
  "focus-ring relative inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-sm border border-transparent font-medium transition-colors disabled:pointer-events-none disabled:opacity-64 [&_svg:not([class*='size-'])]:size-3 [&_svg]:pointer-events-none [&_svg]:shrink-0 [button&,a&]:cursor-pointer [button&,a&]:pointer-coarse:after:absolute [button&,a&]:pointer-coarse:after:size-full [button&,a&]:pointer-coarse:after:min-h-11 [button&,a&]:pointer-coarse:after:min-w-11",
  {
    defaultVariants: {
      size: "default",
      variant: "default",
    },
    variants: {
      size: {
        control:
          "h-7 min-w-7 rounded-md px-[calc(--spacing(2)-1px)] text-sm sm:h-6 sm:min-w-6 sm:text-xs",
        default: "h-5 min-w-5 px-[calc(--spacing(1.5)-1px)] text-xs sm:h-4.5 sm:min-w-4.5",
        // Fractional leading rounds font metrics and raises fixed-height labels, especially under zoom.
        sm: "h-4.5 min-w-4.5 px-[calc(--spacing(1)-1px)] text-2xs leading-none sm:h-4 sm:min-w-4",
      },
      variant: {
        default: "bg-primary text-primary-foreground [button&,a&]:hover:bg-primary/90",
        destructive: "bg-destructive-fill text-white [button&,a&]:hover:bg-destructive-fill/90",
        error: "bg-error-surface text-destructive-foreground",
        info: "bg-info/10 text-info-foreground",
        outline: "border-input text-foreground [button&,a&]:hover:bg-accent",
        secondary: "bg-secondary text-secondary-foreground [button&,a&]:hover:bg-accent",
        success: "bg-success/10 text-success-foreground",
        warning: "bg-warning-surface text-warning-foreground",
        label:
          "bg-[color-mix(in_srgb,var(--label)_10%,transparent)] text-[color-mix(in_srgb,var(--label)_30%,var(--color-foreground))] dark:text-[color-mix(in_srgb,var(--label)_45%,var(--color-foreground))]",
      },
    },
  },
);

interface BadgeProps extends useRender.ComponentProps<"span"> {
  variant?: VariantProps<typeof badgeVariants>["variant"];
  size?: VariantProps<typeof badgeVariants>["size"];
}

function Badge({ className, variant, size, render, ...props }: BadgeProps) {
  const defaultProps = {
    className: cn(badgeVariants({ className, size, variant })),
    "data-slot": "badge",
  };

  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(defaultProps, props),
    render,
  });
}

export { Badge, badgeVariants };
