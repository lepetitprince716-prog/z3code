import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { BrowserBackend } from "./BrowserBackend.ts";

/** A host without ego lite: the browser tools stay hidden and nothing else is called. */
export const layerUnavailable = Layer.mock(BrowserBackend)({
  availability: Effect.succeed({ available: false }),
});
