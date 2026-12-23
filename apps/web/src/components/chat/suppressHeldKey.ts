/**
 * What a key did can take away what it was pressed for, such as a menu or a request, before the
 * held key stops repeating. Keeps those repeats from `scope`, whose message box would type them.
 */
export function suppressHeldKey(key: string, scope: HTMLElement | null) {
  const heldKey = new AbortController();
  const capture = { capture: true, signal: heldKey.signal };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== key) return;
    // A fresh press also clears the listener if the browser missed the keyup.
    if (event.type === "keyup" || !event.repeat) {
      heldKey.abort();
      return;
    }
    if (!(event.target instanceof Node && scope?.contains(event.target))) return;
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("keydown", onKey, capture);
  window.addEventListener("keyup", onKey, capture);
  window.addEventListener("blur", () => heldKey.abort(), { signal: heldKey.signal });
}
