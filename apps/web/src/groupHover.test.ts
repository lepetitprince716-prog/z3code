import { expect, it } from "vite-plus/test";

import { flattenGroupHover } from "../vite/tailwind";

it("names the hovered group first and keeps every other selector", () => {
  expect(
    flattenGroupHover(
      String.raw`.group-hover\:opacity-100:is(:where(.group):hover *),.group-hover\/row\:hidden:is(:where(.group\/row):hover *){opacity:1}@media (hover:hover){.group-hover\/row\:before\:block:is(:where(.group\/row):hover *):before{display:block}}`,
    ),
  ).toBe(
    String.raw`:where(.group):hover .group-hover\:opacity-100,:where(.group\/row):hover .group-hover\/row\:hidden{opacity:1}@media (hover:hover){:where(.group\/row):hover .group-hover\/row\:before\:block:before{display:block}}`,
  );
  expect(
    flattenGroupHover(
      String.raw`.dark\:group-hover\:underline:is(.dark *):is(:where(.group):hover *),.group-focus\:group-hover\:underline:is(:where(.group):focus *):is(:where(.group):hover *){text-decoration-line:underline}`,
    ),
  ).toBe(
    String.raw`:where(.group):hover .dark\:group-hover\:underline:is(.dark *),:where(.group):hover .group-focus\:group-hover\:underline:is(:where(.group):focus *){text-decoration-line:underline}`,
  );
  for (const css of [
    String.raw`.a .c:is(:where(.group):hover *){opacity:1}`,
    String.raw`.group-data-open\:block:is(:where(.group)[data-open] *){display:block}`,
  ]) {
    expect(flattenGroupHover(css)).toBe(css);
  }
});
