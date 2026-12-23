import { create } from "zustand";

interface PageUnderListState {
  /** Set while the phone's list slides over the page the user just left. */
  readonly hold: object | null;
}

const usePageUnderListStore = create<PageUnderListState>(() => ({ hold: null }));

const PHONE_LIST = '[data-slot="sidebar"][data-mobile="true"]';

const nextFrame = () => new Promise(requestAnimationFrame);

async function listStandsStill(hold: object): Promise<void> {
  // A busy page may take several frames to open the sheet, which starts outside the window.
  while (usePageUnderListStore.getState().hold === hold) {
    await nextFrame();
    const list = document.querySelector(PHONE_LIST);
    const slides = list?.getAnimations() ?? [];
    await Promise.allSettled(slides.map((animation) => animation.finished));
    if (!list || (list.checkVisibility() && list.getBoundingClientRect().left === 0)) return;
  }
}

/**
 * The router drops Settings and Usage the moment they are left, so a copy lies between the page
 * and the list in their place.
 */
function copyAppModal(): HTMLElement | null {
  const modal = document.querySelector("[data-app-modal]")?.parentElement;
  let list = document.querySelector(PHONE_LIST);
  if (!modal || !list) return null;
  while (list.parentElement && list.parentElement !== document.body) list = list.parentElement;
  const copy = modal.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  list.before(copy);
  const copies = copy.getElementsByTagName("*");
  Array.from(modal.getElementsByTagName("*")).forEach((element, index) => {
    if (element.scrollTop > 0) copies[index]!.scrollTop = element.scrollTop;
  });
  return copy;
}

/** Keeps the page being left on screen until the list covers it. */
export function holdPageUnderList(): void {
  const hold = {};
  usePageUnderListStore.setState({ hold });
  const copy = copyAppModal();
  void listStandsStill(hold).then(() => {
    copy?.remove();
    if (usePageUnderListStore.getState().hold === hold) releasePageUnderList();
  });
}

export function releasePageUnderList(): void {
  usePageUnderListStore.setState({ hold: null });
}

export function usePageHeldUnderList(): boolean {
  return usePageUnderListStore((state) => state.hold !== null);
}
