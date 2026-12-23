/**
 * Prepares the page for paper and puts it back afterwards: the light palette, since browsers
 * leave out dark backgrounds, and the timeline's rows in reading order. The list reuses its row
 * elements, so their order in the document is not the order on screen.
 */
export function preparePageForPrinting(): void {
  const root = document.documentElement;
  let palette: { readonly dark: boolean; readonly themeId: string | undefined } | null = null;

  window.addEventListener("beforeprint", () => {
    for (const frame of document.querySelectorAll(".messages-timeline-row-frame")) {
      const row = frame.parentElement;
      if (row) row.style.order = String(Math.round(Number.parseFloat(row.style.top)));
    }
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
