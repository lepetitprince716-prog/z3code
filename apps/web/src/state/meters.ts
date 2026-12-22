import { useAtomValue } from "@effect/atom-react";
import type { DailyTurnMeters, DailyTurnMetersInput, EnvironmentId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useState } from "react";

import { serverEnvironment } from "./server";

export interface TurnMetersAnswer {
  readonly environmentId: EnvironmentId;
  readonly meters: DailyTurnMeters;
}

export interface TurnMetersRead {
  readonly answers: readonly TurnMetersAnswer[];
  readonly isPending: boolean;
  /** Workstations that could not answer. */
  readonly failed: readonly EnvironmentId[];
}

/** What each workstation recorded about its turns; the key is the JSON of the read. */
const turnMetersAtom = Atom.family((key: string) =>
  Atom.make((get): TurnMetersRead => {
    const { input, environmentIds } = JSON.parse(key) as {
      readonly input: DailyTurnMetersInput;
      readonly environmentIds: readonly EnvironmentId[];
    };
    const answers: TurnMetersAnswer[] = [];
    const failed: EnvironmentId[] = [];
    let isPending = false;
    for (const environmentId of environmentIds) {
      const result = get(serverEnvironment.dailyTurnMeters({ environmentId, input }));
      const meters = AsyncResult.getOrElse(result, () => null);
      if (meters !== null) answers.push({ environmentId, meters });
      else if (result._tag === "Failure") failed.push(environmentId);
      else isPending = true;
    }
    return { answers, isPending, failed };
  }).pipe(Atom.withLabel(`web-meters:daily:${key}`)),
);

export interface ShownTurnMeters<Window extends DailyTurnMetersInput> {
  readonly window: Window;
  readonly read: TurnMetersRead;
}

/**
 * The turns of a window. While a new window loads, the last one that was answered stays, with its
 * own `window`, so the page changes once instead of emptying first. Null before the first answer.
 */
export function useTurnMeters<Window extends DailyTurnMetersInput>(
  window: Window,
  environmentIds: readonly EnvironmentId[],
): ShownTurnMeters<Window> | null {
  const { sinceDay, untilDay, timeZone, sinceTime, untilTime } = window;
  const read = useAtomValue(
    turnMetersAtom(
      JSON.stringify({
        input: { sinceDay, untilDay, timeZone, sinceTime, untilTime },
        environmentIds,
      }),
    ),
  );
  const [answered, setAnswered] = useState<ShownTurnMeters<Window> | null>(null);
  if (read.isPending) return answered;
  if (answered?.read === read && answered.window === window) return answered;
  const next = { window, read };
  setAnswered(next);
  return next;
}
