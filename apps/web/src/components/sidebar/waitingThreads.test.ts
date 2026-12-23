import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import { nextWaitingThread } from "./waitingThreads";

it("goes round the waiting threads and stops when only the open one waits", () => {
  const { environmentId } = makeThreadFixture();
  const [one, two, other] = ["one", "two", "other"].map((id) =>
    scopeThreadRef(environmentId, ThreadId.make(id)),
  );
  expect(nextWaitingThread([one!, two!], other!)).toEqual(one);
  expect(nextWaitingThread([one!, two!], null)).toEqual(one);
  expect(nextWaitingThread([one!, two!], one!)).toEqual(two);
  expect(nextWaitingThread([one!, two!], two!)).toEqual(one);
  expect(nextWaitingThread([one!], one!)).toBeNull();
  expect(nextWaitingThread([], one!)).toBeNull();
});
