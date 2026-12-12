import { ProjectId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import { ProjectStoreV2 } from "../orchestration-v2/ProjectStore.ts";
import { ServerSettingsService } from "../serverSettings.ts";

export const isThinWorkspace = Context.Reference<(cwd: string) => Effect.Effect<boolean>>(
  "z3code/ThinWorkspace",
  { defaultValue: () => () => Effect.succeed(false) },
);

export const layer = Layer.effect(
  isThinWorkspace,
  Effect.gen(function* () {
    const settings = yield* ServerSettingsService;
    const projects = yield* ProjectStoreV2;
    const path = yield* Path.Path;
    return Effect.fn("ThinWorkspace.includes")(function* (cwd: string) {
      const current = yield* settings.getSettings;
      const projectIds = Object.entries(current.projectSettingsOverrides)
        .filter(([, value]) => value.thinMode !== undefined)
        .map(([key]) => ProjectId.make(key));
      if (projectIds.length === 0) return current.thinMode;
      const roots = yield* projects.listShells({ projectIds });
      let result = current.thinMode;
      let longest = -1;
      for (const { id, workspaceRoot } of roots) {
        if (workspaceRoot.length <= longest) continue;
        const relative = path.relative(workspaceRoot, cwd);
        if (
          !path.isAbsolute(relative) &&
          relative !== ".." &&
          !relative.startsWith(`..${path.sep}`)
        ) {
          result = current.projectSettingsOverrides[id]?.thinMode ?? current.thinMode;
          longest = workspaceRoot.length;
        }
      }
      return result;
    }, Effect.orDie);
  }),
);
