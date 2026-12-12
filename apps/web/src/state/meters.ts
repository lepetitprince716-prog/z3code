import {
  addTurnMeters,
  type DailyTurnMetersInput,
  EMPTY_TURN_METERS,
  type EnvironmentId,
  type TurnMeters,
} from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";

import { serverEnvironment } from "./server";

export interface DailyTurnMetersView {
  /** Days with turns on any of the workstations, newest first. */
  readonly days: ReadonlyArray<{ readonly day: string; readonly meters: TurnMeters }>;
  readonly total: TurnMeters;
  readonly isPending: boolean;
  /** Workstations that could not answer. */
  readonly failed: number;
}

/** Daily meters of several workstations added day by day; the key is the JSON of the read. */
export const dailyTurnMetersAtom = Atom.family((key: string) =>
  Atom.make((get): DailyTurnMetersView => {
    const { input, environmentIds } = JSON.parse(key) as {
      readonly input: DailyTurnMetersInput;
      readonly environmentIds: readonly EnvironmentId[];
    };
    const byDay = new Map<string, TurnMeters>();
    let isPending = false;
    let failed = 0;
    for (const environmentId of environmentIds) {
      const result = get(serverEnvironment.dailyTurnMeters({ environmentId, input }));
      if (result.waiting) isPending = true;
      if (result._tag === "Failure") failed += 1;
      for (const { day, meters } of AsyncResult.getOrElse(result, () => null)?.days ?? []) {
        byDay.set(day, addTurnMeters(byDay.get(day) ?? EMPTY_TURN_METERS, meters));
      }
    }
    const days = [...byDay]
      .toSorted(([left], [right]) => right.localeCompare(left))
      .map(([day, meters]) => ({ day, meters }));
    return {
      days,
      total: days.reduce((sum, { meters }) => addTurnMeters(sum, meters), EMPTY_TURN_METERS),
      isPending,
      failed,
    };
  }).pipe(Atom.withLabel(`web-meters:daily:${key}`)),
);
