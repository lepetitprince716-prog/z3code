import { describe, expect, it } from "vite-plus/test";

import { resolveWebLocaleSelection } from "./locales";

describe("resolveWebLocaleSelection", () => {
  it.each([
    ["system", ["zh-TW", "en-GB"], "en", undefined],
    ["zh", ["en-US"], "zh", "zh"],
  ] as const)("%s with browser languages %j", (language, browserLocales, catalog, formatting) => {
    expect(resolveWebLocaleSelection(language, browserLocales)).toEqual({
      catalogLocale: catalog,
      formattingLocale: formatting,
    });
  });

  it("uses browser languages unless a language is selected", () => {
    const pinned = ["en-US", "zh-CN", "zh"];
    expect(resolveWebLocaleSelection("system", pinned)).toEqual({
      catalogLocale: "en",
      formattingLocale: undefined,
    });
    expect(resolveWebLocaleSelection("zh", pinned)).toEqual({
      catalogLocale: "zh",
      formattingLocale: "zh",
    });
  });
});
