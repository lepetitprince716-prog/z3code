import { T } from "gt-react";
import { Empty, EmptyHeader, EmptyTitle } from "./ui/empty";
import { SidebarInset } from "./ui/sidebar";

export function NoActiveThreadState() {
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>
            <T>Pick a thread to continue</T>
          </EmptyTitle>
        </EmptyHeader>
      </Empty>
    </SidebarInset>
  );
}
