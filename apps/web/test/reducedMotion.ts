import { cdp } from "vite-plus/test/browser";

export async function emulateReducedMotion(reduce: boolean): Promise<AsyncDisposable> {
  const emulate = async (value: string) => {
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
  };
  if (reduce) await emulate("reduce");
  return { [Symbol.asyncDispose]: () => emulate("") };
}
