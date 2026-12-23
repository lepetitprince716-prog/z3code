import { SidebarInset } from "./ui/sidebar";

/** Holds the composer's place while projects load, so the start screen fills in instead of flashing. */
export function StartScreenPlaceholder() {
  return (
    <SidebarInset aria-busy className="h-dvh min-h-0 overflow-hidden">
      <div className="flex flex-1 flex-col before:shrink-0 before:basis-[max(0px,calc(50%-5rem))]">
        <div className="chat-composer-lane w-full">
          <div className="mx-auto h-28 w-full max-w-(--chat-content-max-width) rounded-2xl border bg-card" />
        </div>
      </div>
    </SidebarInset>
  );
}
