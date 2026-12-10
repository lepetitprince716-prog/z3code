import { createLocalServerEnvironmentAtoms } from "@t3tools/client-runtime/state/localServers";

import { connectionAtomRuntime } from "../connection/runtime";

export const localServerEnvironment = createLocalServerEnvironmentAtoms(connectionAtomRuntime);
