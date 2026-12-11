import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { T3_HOME } from "../e2e.config.ts";
import { runPromise } from "./t3.ts";

export async function withFailingCodex(stderr: string, exercise: () => Promise<void>) {
  const { fakeCodex, settingsPath, originalSettings } = await runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const settingsPath = path.join(T3_HOME, "userdata/settings.json");
      return {
        fakeCodex: path.join(T3_HOME, "bin/fake-codex"),
        settingsPath,
        originalSettings: yield* fs.readFileString(settingsPath),
      };
    }),
  );
  const script = `#!/bin/sh
case " $*" in
  *" mcp list --json") printf '%s\\n' '[]'; exit 0;;
esac
printf '%s\\n' '${stderr.replaceAll("'", "'\\''")}' >&2
exit 1
`;
  const settings = JSON.parse(originalSettings);
  settings.providerInstances.codex = {
    driver: "codex",
    enabled: true,
    config: { binaryPath: fakeCodex },
  };
  const nextSettings = JSON.stringify(settings);
  try {
    await runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString(fakeCodex, script, { mode: 0o755 });
        yield* fs.writeFileString(settingsPath, nextSettings);
      }),
    );
    await exercise();
  } finally {
    await runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString(settingsPath, originalSettings);
        yield* fs.remove(fakeCodex, { force: true });
      }),
    );
  }
}
