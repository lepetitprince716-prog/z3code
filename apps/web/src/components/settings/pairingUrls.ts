import { setPairingTokenOnUrl } from "@t3tools/shared/remote";

export function resolvePairingUrl(endpointUrl: string, credential: string): string {
  const url = new URL(endpointUrl);
  url.pathname = "/pair";
  return setPairingTokenOnUrl(url, credential).toString();
}
