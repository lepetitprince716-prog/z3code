import { useMessages } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { scheduledRelativeLabel } from "./scheduledTasksSettings.logic";

// Use the label's minute tick because the compiler caches render-time Date.now() on the timestamp.
export function ScheduledRelativeLabel({
  value,
  past = false,
}: {
  readonly value: string | null;
  /** The value already happened, so within the current minute it is not still to come. */
  readonly past?: boolean;
}) {
  const messages = useMessages();
  const minute = Date.parse(`${useNowMinute()}:00.000Z`);
  const now = past && value !== null ? Math.max(minute, Date.parse(value)) : minute;
  return scheduledRelativeLabel(value, now, messages);
}
