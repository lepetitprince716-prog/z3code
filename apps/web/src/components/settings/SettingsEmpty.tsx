import type { ReactNode } from "react";

/** What a group shows when it has nothing to list: one line, why, and what to do about it. */
export function SettingsEmpty({
  title,
  description,
  role,
  children,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly role?: "status" | "alert";
  readonly children?: ReactNode;
}) {
  return (
    <div role={role} className="flex flex-col items-center px-6 py-8 text-center">
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description ? (
        <p className="mt-1 max-w-md text-pretty text-xs text-muted-foreground">{description}</p>
      ) : null}
      {children ? <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div> : null}
    </div>
  );
}
