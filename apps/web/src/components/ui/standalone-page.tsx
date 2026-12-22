import type { ReactNode } from "react";

import { APP_BASE_NAME } from "../../branding";
import { AppMark } from "../AppMark";

export function StandalonePage({ children }: { readonly children: ReactNode }) {
  return (
    // The page owns scrolling because root cannot scroll; safe centering keeps tall content top-aligned.
    <div className="flex h-full items-center-safe justify-center overflow-y-auto scrollbar-gutter-both bg-background px-4 py-10 text-foreground sm:px-6">
      <section className="w-full max-w-md">{children}</section>
    </div>
  );
}

export function StandalonePageHeader({
  context,
  title,
  description,
}: {
  readonly context?: ReactNode;
  readonly title: ReactNode;
  readonly description: ReactNode;
}) {
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2" role="img" aria-label={APP_BASE_NAME}>
          <AppMark className="size-6 shrink-0 text-foreground" aria-hidden />
          <span className="font-medium text-base text-foreground">{APP_BASE_NAME}</span>
        </span>
        {context ? <span className="text-secondary-label text-sm">{context}</span> : null}
      </div>
      <h1 className="mt-8 text-xl leading-tight font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
    </>
  );
}
