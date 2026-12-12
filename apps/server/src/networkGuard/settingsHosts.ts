import type { ServerSettings } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ServerSettingsService from "../serverSettings.ts";
import { type AllowedHostEntry, setAllowedHosts } from "./networkGuard.ts";

const OTLP_URL_SETTINGS = ["otlpTracesUrl", "otlpMetricsUrl", "otlpLogsUrl"] as const;

/** Every host a setting points the server at, with the setting that names it. */
export const settingsHosts = (settings: ServerSettings): ReadonlyArray<AllowedHostEntry> =>
  [
    ...Object.entries(settings.textGenerators).map(
      ([id, generator]) => [`textGenerators.${id}.baseUrl`, generator.baseUrl] as const,
    ),
    ...OTLP_URL_SETTINGS.map(
      (key) => [`observability.${key}`, settings.observability[key]] as const,
    ),
  ].flatMap(([source, url]) => {
    const host = URL.parse(url)?.hostname;
    return host ? [{ host, source }] : [];
  });

/** Keeps the guard's list in step with the saved settings, from the first read on. */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const settings = yield* ServerSettingsService.ServerSettingsService;
    const changes = yield* settings.subscribeChanges;
    const allow = (next: ServerSettings) => setAllowedHosts("settings", settingsHosts(next));
    allow(yield* settings.getSettings);
    yield* Stream.runForEach(changes, (next) => Effect.sync(() => allow(next))).pipe(
      Effect.forkScoped,
    );
  }),
);
