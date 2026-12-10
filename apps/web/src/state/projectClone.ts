import { createProjectCloneEnvironmentAtoms } from "@t3tools/client-runtime/state/project-clone";

import { connectionAtomRuntime } from "../connection/runtime";

export const projectCloneEnvironment = createProjectCloneEnvironmentAtoms(connectionAtomRuntime);
