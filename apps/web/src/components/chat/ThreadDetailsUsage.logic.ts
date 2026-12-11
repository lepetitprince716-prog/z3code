import type {
  ProviderInstanceId,
  ServerProvider,
  ServerProviderUsageLimits,
} from "@t3tools/contracts";

export function resolveThreadDetailsLimits(
  providerInstanceId: ProviderInstanceId | null,
  providers: readonly ServerProvider[],
): ServerProviderUsageLimits | null {
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  return provider?.usageLimits ?? null;
}
