import type { EnvironmentId } from "@t3tools/contracts";
import { makeWindow } from "@t3tools/shared/usageFormat";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { useTurnMeters } from "../../state/meters";
import { Button } from "../ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "../ui/empty";

export const LONGEST_WINDOW_DAYS = 90;

/** A period without any turns: offers the longest period when that has some, else a first turn. */
export function UsageEmpty({
  environmentIds,
  onShowLongest,
}: {
  readonly environmentIds: readonly EnvironmentId[];
  readonly onShowLongest: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [longest] = useState(() => makeWindow(LONGEST_WINDOW_DAYS));
  const turns = useTurnMeters(longest, environmentIds);
  const hasEarlier = turns?.read.answers.some(({ meters }) => meters.days.length > 0) ?? false;
  return (
    <Empty size="compact">
      <EmptyHeader>
        <EmptyTitle>
          <T>No use in this period</T>
        </EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        {turns === null ? null : hasEarlier ? (
          <Button variant="outline" size="sm" onClick={onShowLongest}>
            {gt`Show ${{ days: LONGEST_WINDOW_DAYS }} days`}
          </Button>
        ) : (
          <Button variant="outline" size="sm" onClick={() => void navigate({ to: "/" })}>
            <T>Start a thread</T>
          </Button>
        )}
      </EmptyContent>
    </Empty>
  );
}
