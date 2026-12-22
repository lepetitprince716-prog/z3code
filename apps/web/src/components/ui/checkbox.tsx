import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";

import { cn } from "~/lib/utils";

const rootClassName =
  "focus-ring relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-sm border border-foreground/45 transition-colors pointer-coarse:after:absolute pointer-coarse:after:-inset-3 focus-visible:inset-shadow-[0_0_0_2px_var(--background)] aria-invalid:border-destructive data-checked:border-primary data-checked:bg-primary data-indeterminate:border-primary data-indeterminate:bg-primary data-disabled:opacity-64 sm:size-4";

const indicatorClassName =
  "flex items-center justify-center text-primary-foreground data-unchecked:hidden";

const glyphs = {
  check: "M5.252 12.7 10.2 18.63 18.748 5.37",
  minus: "M5.252 12h13.496",
};

// Drawn here because a muted icon rule on the row around it must not grey it out.
function CheckboxGlyph({ glyph }: { glyph: keyof typeof glyphs }) {
  return (
    <svg
      className="size-3.5 text-current sm:size-3"
      fill="none"
      height="24"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="3"
      viewBox="0 0 24 24"
      width="24"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d={glyphs[glyph]} />
    </svg>
  );
}

function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      className={cn(rootClassName, className)}
      data-slot="checkbox"
      {...props}
    >
      <CheckboxPrimitive.Indicator
        className={indicatorClassName}
        data-slot="checkbox-indicator"
        render={(props, state) => (
          <span {...props}>
            <CheckboxGlyph glyph={state.indeterminate ? "minus" : "check"} />
          </span>
        )}
      />
    </CheckboxPrimitive.Root>
  );
}

// Checkbox's look without its hidden input, for a row that is itself the button.
function CheckboxMark({ checked }: { checked: boolean }) {
  const state = checked ? { "data-checked": "" } : { "data-unchecked": "" };
  return (
    <span aria-hidden className={rootClassName} data-slot="checkbox" {...state}>
      <span className={indicatorClassName} data-slot="checkbox-indicator" {...state}>
        <CheckboxGlyph glyph="check" />
      </span>
    </span>
  );
}

export { Checkbox, CheckboxMark };
