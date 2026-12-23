/** Chromium on a desktop has it; elsewhere the control for it is not there. */
export const canPopOut = () => "documentPictureInPicture" in window;

/** Keeps the other document's root looking like this one's: theme, fonts, sizes and language. */
function mirrorRoot(target: Document): () => void {
  const from = document.documentElement;
  const to = target.documentElement;
  const mirror = () => {
    for (const { name, value } of from.attributes) {
      if (to.getAttribute(name) !== value) to.setAttribute(name, value);
    }
    for (const { name } of Array.from(to.attributes)) {
      if (!from.hasAttribute(name)) to.removeAttribute(name);
    }
  };
  mirror();
  const observer = new MutationObserver(mirror);
  observer.observe(from, { attributes: true });
  return () => observer.disconnect();
}

/** The new document starts without the page's styles; copies resolve to the same cached files. */
function copyStyles(target: Document): Promise<unknown> {
  const loads: Array<Promise<unknown>> = [];
  for (const source of document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
    'link[rel="stylesheet"], style',
  )) {
    const copy = target.importNode(source, true);
    if (source instanceof HTMLLinkElement && "href" in copy) {
      copy.href = source.href;
      loads.push(
        new Promise((resolve) => {
          copy.addEventListener("load", resolve);
          copy.addEventListener("error", resolve);
        }),
      );
    }
    target.head.append(copy);
  }
  return Promise.all(loads);
}

export async function openInboxWindow(title: string, onClose: () => void): Promise<Window> {
  const target = await window.documentPictureInPicture.requestWindow({ width: 440, height: 560 });
  target.document.title = title;
  target.document.body.className = document.body.className;
  const stopMirroring = mirrorRoot(target.document);
  target.addEventListener("pagehide", () => {
    stopMirroring();
    onClose();
  });
  await copyStyles(target.document);
  return target;
}
