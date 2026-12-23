import "~/index.css";

import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { MiddleTruncate } from "./middle-truncate";

it("cuts a path after a whole letter while the dialog around it is still growing", async () => {
  const paths = (scale: number) =>
    [150, 152, 154, 156].map((width) => (
      <div key={width} style={{ width, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
        <MiddleTruncate value="/work/projects/kitchen/recipes/recipe-box" />
      </div>
    ));
  await using _screen = await render(
    <>
      {paths(1)}
      {paths(0.9)}
    </>,
  );

  const gaps = await vi.waitFor(() => {
    const heads = [...document.querySelectorAll<HTMLElement>("[data-overflow]")];
    expect(heads).toHaveLength(8);
    return heads.map(
      (head) => -Number.parseFloat(getComputedStyle(head.nextElementSibling!).translate),
    );
  });
  for (let index = 0; index < 4; index++)
    expect(Math.abs(gaps[index]! - gaps[index + 4]!)).toBeLessThan(1);
});
