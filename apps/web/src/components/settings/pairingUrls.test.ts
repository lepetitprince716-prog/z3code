import { describe, expect, it } from "vite-plus/test";

import { resolvePairingUrl } from "./pairingUrls";

describe("settings pairing URL helpers", () => {
  it.each([
    [
      "http://workstation.example.test:3773",
      "http://workstation.example.test:3773/pair#token=PAIRCODE",
    ],
    ["https://workstation.example.test", "https://workstation.example.test/pair#token=PAIRCODE"],
  ])("uses the endpoint's own pairing page for %s", (endpoint, link) => {
    expect(resolvePairingUrl(endpoint, "PAIRCODE")).toBe(link);
  });
});
