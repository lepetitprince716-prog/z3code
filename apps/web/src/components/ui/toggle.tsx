import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "~/lib/utils";

const toggleVariants = cva(
  "focus-ring [&_svg]:-mx-0.5 relative inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-transparent font-medium text-muted-foreground text-sm transition-colors pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-64 aria-disabled:opacity-64 data-pressed:bg-accent data-pressed:text-accent-foreground [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    defaultVariants: {
      size: "default",
      variant: "ghost",
    },
    variants: {
      size: {
        compact:
          "h-7 min-w-7 rounded-md px-[calc(--spacing(1)-1px)] text-xs [&_svg:not([class*='size-'])]:size-3.5",
        default: "h-10 min-w-10 px-[calc(--spacing(2)-1px)] sm:h-8 sm:min-w-8",
        segmented: "h-8 min-w-0 rounded-md px-2.5 text-xs sm:h-6",
        sm: "h-9 min-w-9 px-[calc(--spacing(1.5)-1px)] sm:h-7 sm:min-w-7",
        xs: "h-7 min-w-7 rounded-md px-[calc(--spacing(1)-1px)] sm:h-6 sm:min-w-6 [&_svg:not([class*='size-'])]:size-3.5",
      },
      variant: {
        ghost: "",
        outline: "border-input not-dark:bg-background",
        segmented:
          "hover:bg-transparent data-pressed:bg-background data-pressed:text-foreground dark:data-pressed:bg-input",
      },
    },
  },
);

function Toggle({
  className,
  variant,
  size,
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive
      className={cn(toggleVariants({ className, size, variant }))}
      data-slot="toggle"
      {...props}
    />
  );
}

export { Toggle, toggleVariants };
