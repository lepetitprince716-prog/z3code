import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";

import { cn } from "~/lib/utils";

function RadioGroup({ className, ...props }: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      className={cn("flex flex-col gap-3", className)}
      data-slot="radio-group"
      {...props}
    />
  );
}

function Radio({ className, ...props }: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      className={cn(
        "focus-ring relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border border-foreground/45 transition-colors pointer-coarse:after:absolute pointer-coarse:after:-inset-3 focus-visible:inset-shadow-[0_0_0_2px_var(--background)] aria-invalid:border-destructive data-checked:border-primary data-checked:bg-primary data-disabled:opacity-64 sm:size-4",
        className,
      )}
      data-slot="radio"
      {...props}
    >
      <RadioPrimitive.Indicator
        className="size-2 rounded-full bg-primary-foreground data-unchecked:hidden sm:size-1.5"
        data-slot="radio-indicator"
      />
    </RadioPrimitive.Root>
  );
}

export { RadioGroup, Radio, Radio as RadioGroupItem };
