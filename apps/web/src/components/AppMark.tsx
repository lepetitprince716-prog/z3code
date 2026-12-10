import type { SVGProps } from "react";

export function AppMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 25.4 25.4" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M1.5 1.5h12l-1.75 1.75M4.85 10.15 1.5 13.5h5.52M6.7 6.7h12l-1.75 1.75M10.05 15.35 6.7 18.7h5.52M11.9 11.9h12l-12 12h12"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="3"
      />
    </svg>
  );
}
