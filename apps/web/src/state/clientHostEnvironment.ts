import type { ConnectionTarget } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { isLoopbackHostname } from "../environments/primary/target";
import { environmentPresentations } from "./presentation";

export function isClientHostEnvironment(target: ConnectionTarget | null): boolean {
  if (target?._tag !== "PrimaryConnectionTarget") return false;
  try {
    const { hostname } = new URL(target.httpBaseUrl);
    return isLoopbackHostname(hostname) || hostname.endsWith(".localhost");
  } catch {
    return false;
  }
}

export const clientHostEnvironmentAtom = Atom.family((environmentId: EnvironmentId | null) =>
  Atom.make((get) => {
    if (environmentId === null) return false;
    return isClientHostEnvironment(
      get(environmentPresentations.presentationAtom(environmentId))?.entry.target ?? null,
    );
  }),
);
