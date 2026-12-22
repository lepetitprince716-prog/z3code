import { cva, type VariantProps } from "class-variance-authority";
import { Children, isValidElement } from "react";
import type * as React from "react";

import { cn } from "~/lib/utils";

const alertVariants = cva("relative rounded-xl px-3 py-2.5 text-foreground text-sm", {
  defaultVariants: {
    size: "default",
    surface: "default",
    variant: "default",
  },
  variants: {
    size: {
      default: "",
      compact: "py-2 text-xs",
    },
    surface: {
      default: "",
      // Over the conversation the tone needs a solid base and an edge.
      glass: "alert-glass border border-border",
    },
    variant: {
      default: "bg-muted [&_[data-slot=alert-icon]]:text-icon-muted",
      sidebar: "rounded-lg bg-sidebar-control-surface px-2 py-1.5 text-2xs leading-4",
      error: "bg-error-surface [&_[data-slot=alert-icon]]:text-error",
      info: "bg-info/9 [&_[data-slot=alert-icon]]:text-info",
      success: "bg-success/9 [&_[data-slot=alert-icon]]:text-success",
      warning: "bg-warning-surface [&_[data-slot=alert-icon]]:text-warning",
    },
  },
});

function alertChildSlot(child: React.ReactElement): string | undefined {
  const propsSlot = (child.props as Record<string, string | undefined>)["data-slot"];
  if (propsSlot) {
    return propsSlot;
  }

  const type = child.type as { displayName?: string; name?: string };
  switch (type.displayName ?? type.name) {
    case "AlertAction":
      return "alert-action";
    case "AlertTitle":
      return "alert-title";
    case "AlertDescription":
      return "alert-description";
    default:
      return undefined;
  }
}

function Alert({
  className,
  variant,
  size,
  surface,
  controlAlignment = "center",
  children,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof alertVariants> & {
    controlAlignment?: "center" | "first-line";
  }) {
  const icon: React.ReactNode[] = [];
  const content: React.ReactNode[] = [];
  const action: React.ReactNode[] = [];

  Children.forEach(children, (child) => {
    if (!isValidElement(child)) {
      content.push(child);
      return;
    }
    const slot = alertChildSlot(child);
    if (slot === "alert-action") {
      action.push(child);
    } else if (slot === "alert-title" || slot === "alert-description") {
      content.push(child);
    } else {
      icon.push(child);
    }
  });

  return (
    <div
      className={cn(alertVariants({ size, surface, variant }), className)}
      data-slot="alert"
      data-variant={variant ?? "default"}
      role="alert"
      {...props}
    >
      <div
        className={cn(
          "flex flex-wrap gap-2",
          controlAlignment === "first-line" ? "items-start" : "items-center",
          controlAlignment === "first-line" &&
            action.length > 0 &&
            "min-h-7 pt-1 sm:min-h-6 sm:pt-0.5",
        )}
      >
        <div className="flex min-w-0 grow basis-[min(12rem,100%)] items-start gap-2">
          {icon.length > 0 && (
            <div
              className="flex h-lh w-4 shrink-0 items-center justify-center [&>svg]:size-4"
              data-slot="alert-icon"
            >
              {icon}
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">{content}</div>
        </div>
        {action.length > 0 && (
          <div
            className={cn(
              "ml-auto flex shrink-0 items-center",
              controlAlignment === "first-line" ? "h-lh self-start" : "self-center",
            )}
          >
            {action}
          </div>
        )}
      </div>
    </div>
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("font-medium", className)} data-slot="alert-title" {...props} />;
}

function AlertDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col gap-2 text-muted-foreground", className)}
      data-slot="alert-description"
      {...props}
    />
  );
}

function AlertAction({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex gap-1", className)} data-slot="alert-action" {...props} />;
}

AlertTitle.displayName = "AlertTitle";
AlertDescription.displayName = "AlertDescription";
AlertAction.displayName = "AlertAction";

export { Alert, AlertTitle, AlertDescription, AlertAction };
