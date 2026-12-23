import type { ReactNode } from "react";

import { APP_BASE_NAME } from "../../branding";
import { AppMark } from "../AppMark";

export function StandalonePage({ children }: { readonly children: ReactNode }) {
  return (
    // The page owns scrolling because root cannot scroll. The column starts at a fixed height, so
    // the mark, the sentence and the action stay where they are when one state replaces another.
    <div className="flex h-full min-w-0 flex-1 justify-center overflow-y-auto scrollbar-gutter-both bg-background px-6 pt-[max(2.5rem,18svh)] pb-10 text-foreground">
      <section className="h-fit w-full max-w-sm">{children}</section>
    </div>
  );
}

export function StandalonePageHeader({
  title,
  description,
}: {
  readonly title: ReactNode;
  readonly description: ReactNode;
}) {
  return (
    <>
      <AppMark className="size-10 text-foreground" role="img" aria-label={APP_BASE_NAME} />
      <h1 className="mt-6 text-2xl leading-tight font-semibold text-balance [overflow-wrap:anywhere]">
        {title}
      </h1>
      <p className="mt-2 text-pretty text-sm [overflow-wrap:anywhere] text-muted-foreground">
        {description}
      </p>
    </>
  );
}

/** The primary action first, full width; anything else sits under it. */
export function StandalonePageActions({ children }: { readonly children: ReactNode }) {
  return <div className="mt-6 grid gap-2">{children}</div>;
}
