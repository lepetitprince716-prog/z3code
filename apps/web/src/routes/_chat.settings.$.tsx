import { createFileRoute, redirect } from "@tanstack/react-router";

// Without it, an unknown section would match a thread's address, with "settings" as its workstation.
export const Route = createFileRoute("/_chat/settings/$")({
  beforeLoad: ({ params }) => {
    // The list of settings on a phone, /settings itself, matches too.
    if (params._splat) throw redirect({ to: "/settings/general", replace: true });
  },
});
