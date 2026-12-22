import { useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "../../lib/utils";
import { AnimatedHeight } from "../AnimatedHeight";
import { DialogPopup, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "./dialog";
import { ScrollArea } from "./scroll-area";

export function WizardPopup({
  children,
  size = "default",
  ...props
}: Omit<ComponentProps<typeof DialogPopup>, "className" | "style"> & {
  readonly size?: "default" | "wide";
}) {
  return (
    <DialogPopup {...props} className={size === "wide" ? "max-w-3xl" : "max-w-xl"}>
      <div className="flex min-h-0 flex-col overflow-x-clip">{children}</div>
    </DialogPopup>
  );
}

export function WizardHeader({
  title,
  description,
  identity,
  children,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly identity?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <DialogHeader>
      <DialogTitle className={identity ? "sr-only" : undefined}>{title}</DialogTitle>
      {identity}
      {description ? <DialogDescription>{description}</DialogDescription> : null}
      {children}
    </DialogHeader>
  );
}

export function WizardFooter({
  children,
  leading,
}: {
  readonly children: ReactNode;
  readonly leading?: ReactNode;
}) {
  return (
    <DialogFooter className={leading ? "sm:justify-between" : undefined}>
      {leading}
      {leading ? (
        <div className="flex flex-col-reverse gap-2 sm:flex-row">{children}</div>
      ) : (
        children
      )}
    </DialogFooter>
  );
}

export function WizardSteps({
  steps,
  currentStep,
  summaries,
  showSummaries = false,
  onStepChange,
  isStepDisabled,
}: {
  readonly steps: readonly string[];
  readonly currentStep: number;
  readonly summaries?: readonly (string | null)[];
  readonly showSummaries?: boolean;
  readonly isStepDisabled?: (step: number) => boolean;
  readonly onStepChange?: (step: number) => void;
}) {
  const gt = useGT();
  const Step = onStepChange ? "button" : "div";
  return (
    <ol
      className="mt-2 grid auto-cols-fr grid-flow-col gap-0.5 rounded-lg bg-secondary p-0.5"
      role="list"
      aria-label={gt`Setup progress`}
    >
      {steps.map((step, index) => (
        <li key={step} className="min-w-0">
          <Step
            {...(onStepChange
              ? { type: "button" as const, disabled: isStepDisabled?.(index) }
              : {})}
            className={cn(
              "focus-ring flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2.5 text-left text-muted-foreground transition-colors pointer-coarse:h-10 max-sm:h-10 max-sm:justify-center max-sm:px-2",
              onStepChange && "cursor-pointer hover:text-foreground disabled:cursor-default",
              index === currentStep && "bg-background text-foreground dark:bg-input",
            )}
            aria-current={index === currentStep ? "step" : undefined}
            aria-label={
              index < currentStep && summaries?.[index]
                ? gt`${{ step }}, step ${{ number: index + 1 }}, ${{ summary: summaries[index] }}`
                : gt`${{ step }}, step ${{ number: index + 1 }}`
            }
            onClick={onStepChange ? () => onStepChange(index) : undefined}
          >
            <span
              className={cn(
                "grid size-4.5 shrink-0 place-items-center rounded-full border border-current text-2xs font-medium tabular-nums",
                index === currentStep && "border-primary bg-primary text-primary-foreground",
              )}
              aria-hidden
            >
              {index < currentStep ? <CheckIcon className="size-3 shrink-0" /> : index + 1}
            </span>
            <span
              className={cn(
                "min-w-0 truncate text-sm font-medium",
                index !== currentStep && "max-sm:hidden",
              )}
            >
              {step}
              {showSummaries && index < currentStep && summaries?.[index]
                ? `: ${summaries[index]}`
                : null}
            </span>
          </Step>
        </li>
      ))}
    </ol>
  );
}

export function WizardPanel({
  children,
  holdHeight = false,
  className,
}: {
  readonly children: ReactNode;
  readonly holdHeight?: boolean;
  readonly className?: string;
}) {
  return (
    <div data-slot="dialog-panel" className="flex min-h-0 min-w-0 flex-col">
      <ScrollArea>
        <div className={cn("px-5 pt-2 pb-3", className)}>
          <AnimatedHeight holdHeight={holdHeight}>{children}</AnimatedHeight>
        </div>
      </ScrollArea>
    </div>
  );
}
