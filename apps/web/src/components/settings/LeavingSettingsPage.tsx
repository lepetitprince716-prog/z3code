import { Component, type RefObject } from "react";

interface LeavingSettingsPageProps {
  readonly pageRef: RefObject<HTMLElement | null>;
  readonly showsList: boolean;
  /** Zero lets the page go at once. */
  readonly durationMs: number;
}

/**
 * The router drops a page the moment it is left, so on a phone a copy stands in for it until the
 * list has slid over. A class, because only `getSnapshotBeforeUpdate` still finds the page.
 */
export class LeavingSettingsPage extends Component<LeavingSettingsPageProps> {
  private copy: HTMLElement | null = null;

  override getSnapshotBeforeUpdate(previous: LeavingSettingsPageProps): (() => void) | null {
    const { pageRef, showsList, durationMs } = this.props;
    const page = pageRef.current;
    if (!page || previous.showsList || !showsList || durationMs === 0) return null;
    const copy = page.cloneNode(true) as HTMLElement;
    const elements = page.getElementsByTagName("*");
    const scrolled = Array.from(elements, (element) => element.scrollTop);
    copy.inert = true;
    copy.setAttribute("aria-hidden", "true");
    return () => {
      page.after(copy);
      const copies = copy.getElementsByTagName("*");
      scrolled.forEach((top, index) => {
        if (top > 0) copies[index]!.scrollTop = top;
      });
      this.copy = copy;
      setTimeout(() => copy.remove(), durationMs);
    };
  }

  override componentDidUpdate(
    _previous: LeavingSettingsPageProps,
    _state: unknown,
    showCopy: (() => void) | null,
  ) {
    // The page opened again before the list covered it, and a second one would stand beside it.
    if (!this.props.showsList) this.copy?.remove();
    showCopy?.();
  }

  override render() {
    return null;
  }
}
