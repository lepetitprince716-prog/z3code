import type { ParsedLocation } from "@tanstack/react-router";

import { getClientSettings } from "../../hooks/useSettings";

const SETTINGS_LIST_PATHNAME = "/settings";

// Set while the browser has already animated Back itself, as it does for a swipe from the edge.
let browserAnimatedBack = false;

function settingsSlideTypes(from: ParsedLocation | undefined, to: ParsedLocation) {
  const alreadyAnimated = browserAnimatedBack;
  browserAnimatedBack = false;
  if (!from?.pathname.startsWith(SETTINGS_LIST_PATHNAME) || alreadyAnimated) return false;
  const opensPage =
    from.pathname === SETTINGS_LIST_PATHNAME &&
    to.pathname.startsWith(`${SETTINGS_LIST_PATHNAME}/`);
  const returns =
    to.pathname === SETTINGS_LIST_PATHNAME && from.pathname !== SETTINGS_LIST_PATHNAME;
  if (!opensPage && !returns) return false;
  const { panelAnimationDurationMs } = getClientSettings();
  if (
    panelAnimationDurationMs === 0 ||
    !window.matchMedia("(width < 40rem) and (prefers-reduced-motion: no-preference)").matches
  )
    return false;
  document.documentElement.style.setProperty(
    "--settings-slide-duration",
    `${panelAnimationDurationMs}ms`,
  );
  return [opensPage ? "settings-page-in" : "settings-page-out"];
}

/**
 * Slides between the list of settings and a page on a phone. A view transition, because the page
 * is gone from the document as soon as Back is pressed and only its picture can still leave.
 */
export function settingsSlideViewTransition() {
  // Without types a browser would cross-fade every navigation of the app.
  if (!CSS.supports("selector(:active-view-transition-type(a))")) return false;
  window.addEventListener("popstate", (event) => {
    browserAnimatedBack = event.hasUAVisualTransition;
  });
  return {
    types: ({
      fromLocation,
      toLocation,
    }: {
      fromLocation?: ParsedLocation;
      toLocation: ParsedLocation;
    }) => settingsSlideTypes(fromLocation, toLocation),
  };
}
