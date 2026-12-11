import type {
  ProviderInstanceId,
  ServerProvider,
  ServerProviderUsageLimits,
} from "@t3tools/contracts";
import { sortUsageWindows } from "@t3tools/shared/usageLimits";

export function resolveThreadDetailsLimits(
  providerInstanceId: ProviderInstanceId | null,
  providers: readonly ServerProvider[],
): ServerProviderUsageLimits | null {
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  if (provider?.usageLimits === undefined) return null;
  const limits = provider.usageLimits;
  const windows = sortUsageWindows(provider.driver, limits.windows);
  return windows === limits.windows ? limits : { ...limits, windows };
}
