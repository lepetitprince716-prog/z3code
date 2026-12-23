import { useGT } from "gt-react";
import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Button } from "../ui/button";

const SHOWN_AT_FIRST = 8;

/** Shows the first rows of a list that can get long, and the rest on request. */
export function SettingsLongList({ rows }: { readonly rows: ReadonlyArray<ReactNode> }) {
  const gt = useGT();
  const [showsAll, setShowsAll] = useState(false);
  const footer = useRef<HTMLDivElement>(null);
  const showAll = () => {
    const lastShown = footer.current?.previousElementSibling;
    flushSync(() => setShowsAll(true));
    lastShown?.nextElementSibling?.querySelector<HTMLElement>("button, a, input")?.focus();
  };
  const isCut = !showsAll && rows.length > SHOWN_AT_FIRST;
  return (
    <>
      {isCut ? rows.slice(0, SHOWN_AT_FIRST) : rows}
      {isCut ? (
        <div ref={footer} className="p-1">
          <Button size="sm" variant="ghost-muted" onClick={showAll}>
            {gt`Show all ${{ count: rows.length }}`}
          </Button>
        </div>
      ) : null}
    </>
  );
}
