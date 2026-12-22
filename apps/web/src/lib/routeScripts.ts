/** The template in index.html in which the build lists the scripts. */
export const ROUTE_SCRIPTS_ID = "route-scripts";

const ROUTE_SHOWN_KEY = "t3code:conversation-route-shown";

/** Downloads the conversation route's scripts. Until then the browser ignores the list. */
export function downloadRouteScripts() {
  const list = document.getElementById(ROUTE_SCRIPTS_ID) as HTMLTemplateElement | null;
  if (list) document.head.append(list.content);
}

/** A browser that is not paired yet opens on the pairing page, which needs none of them. */
export function opensOnConversationRoute() {
  try {
    return localStorage.getItem(ROUTE_SHOWN_KEY) !== null;
  } catch {
    return false;
  }
}

export function rememberConversationRoute() {
  try {
    localStorage.setItem(ROUTE_SHOWN_KEY, "1");
  } catch {
    // Without storage every page starts as if the browser were not paired.
  }
}
