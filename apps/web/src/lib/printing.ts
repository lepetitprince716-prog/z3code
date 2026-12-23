/** Gives paper the light palette, since browsers leave out dark backgrounds, and puts it back. */
export function preparePageForPrinting(): void {
  const root = document.documentElement;
  let palette: { readonly dark: boolean; readonly themeId: string | undefined } | null = null;

  window.addEventListener("beforeprint", () => {
    palette ??= { dark: root.classList.contains("dark"), themeId: root.dataset.themeId };
    root.classList.remove("dark");
    delete root.dataset.themeId;
  });
  window.addEventListener("afterprint", () => {
    if (palette === null) return;
    root.classList.toggle("dark", palette.dark);
    if (palette.themeId !== undefined) root.dataset.themeId = palette.themeId;
    palette = null;
  });
}
