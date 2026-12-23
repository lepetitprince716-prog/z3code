import { lazy, Suspense } from "react";

import { importInbox, useInboxStore } from "./inboxStore";

const Inbox = lazy(() => importInbox().then((module) => ({ default: module.Inbox })));

export function InboxHost() {
  const loaded = useInboxStore((state) => state.loaded);
  return loaded ? (
    <Suspense fallback={null}>
      <Inbox />
    </Suspense>
  ) : null;
}
