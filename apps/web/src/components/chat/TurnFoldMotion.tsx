import type { LegendListRef } from "@legendapp/list/react";
import { Component, type RefObject } from "react";

interface TurnFoldMotionProps {
  readonly listRef: RefObject<LegendListRef | null>;
  readonly threadKey: string | null;
  readonly isWorking: boolean;
  readonly disabled: boolean;
}

/** The last answer's positioned list item. Its rows clip, so the item moves as a whole. */
function lastAnswer(list: LegendListRef | null): HTMLElement | null {
  const answers = list
    ?.getScrollableNode()
    ?.querySelectorAll<HTMLElement>("[data-message-role=assistant]");
  const last = answers?.item(answers.length - 1);
  const frame = last?.closest(".messages-timeline-row-frame");
  return frame?.parentElement ?? null;
}

/**
 * Slides the answer into place when the work above it folds at the end of a turn. A class, because
 * only `getSnapshotBeforeUpdate` can read where the answer was before the fold moves it.
 */
export class TurnFoldMotion extends Component<TurnFoldMotionProps> {
  override getSnapshotBeforeUpdate(previous: TurnFoldMotionProps): number | null {
    const { props } = this;
    if (!previous.isWorking || props.isWorking || props.disabled) return null;
    if (previous.threadKey !== props.threadKey) return null;
    return lastAnswer(props.listRef.current)?.getBoundingClientRect().top ?? null;
  }

  override componentDidUpdate(_props: TurnFoldMotionProps, _state: unknown, before: number | null) {
    if (before === null) return;
    // The list places its rows after this commit and before the next paint.
    requestAnimationFrame(() => {
      const answer = lastAnswer(this.props.listRef.current);
      const offset = answer ? before - answer.getBoundingClientRect().top : 0;
      if (Math.abs(offset) < 1) return;
      answer?.animate([{ translate: `0 ${offset}px` }, { translate: "none" }], {
        duration: 200,
        easing: "ease-out",
      });
    });
  }

  override render() {
    return null;
  }
}
