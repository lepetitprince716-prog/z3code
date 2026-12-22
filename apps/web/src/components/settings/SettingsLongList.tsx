import { useGT } from "gt-react";
import { type ReactNode, useState } from "react";

import { Button } from "../ui/button";

const SHOWN_AT_FIRST = 8;

/** Shows the first rows of a list that can get long, and the rest on request. */
export function SettingsLongList({ rows }: { readonly rows: ReadonlyArray<ReactNode> }) {
  const gt = useGT();
  const [showsAll, setShowsAll] = useState(false);
  if (showsAll || rows.length <= SHOWN_AT_FIRST) return rows;
  return (
    <>
      {rows.slice(0, SHOWN_AT_FIRST)}
      <div className="p-1">
        <Button size="sm" variant="ghost-muted" onClick={() => setShowsAll(true)}>
          {gt`Show all ${{ count: rows.length }}`}
        </Button>
      </div>
    </>
  );
}
