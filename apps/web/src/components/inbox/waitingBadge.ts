let shown = 0;
let mark: Promise<HTMLImageElement> | null = null;
let original: string | null = null;

function loadMark() {
  mark ??= new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", reject);
    image.src = "/icon-192x192.png";
  });
  return mark;
}

/** The app's mark with the count in its corner. A tab icon follows no theme. */
function drawIcon(image: HTMLImageElement, count: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, 64, 64);
  const dot = (radius: number) => {
    context.beginPath();
    context.arc(43, 43, radius, 0, Math.PI * 2);
    context.fill();
  };
  context.globalCompositeOperation = "destination-out";
  dot(25);
  context.globalCompositeOperation = "source-over";
  context.fillStyle = "#f04a00";
  dot(21);
  context.fillStyle = "#17181a";
  context.font = `700 ${count > 9 ? 24 : 34}px "Segoe UI", system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(count > 9 ? "9+" : String(count), 43, 45);
  return canvas.toDataURL("image/png");
}

/** Shows how many threads wait on the tab icon and on the installed app's icon. */
export async function setWaitingBadge(count: number): Promise<void> {
  shown = count;
  // Browsers that cannot badge an app icon leave these out or refuse them.
  void navigator.setAppBadge?.(count).catch(() => {});
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link === null) return;
  original ??= link.href;
  if (count === 0) {
    link.href = original;
    return;
  }
  const image = await loadMark();
  if (shown === count) link.href = drawIcon(image, count);
}
