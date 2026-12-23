import { useNavigate, useRouter } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { ArrowLeftIcon } from "lucide-react";
import { createContext, type ReactNode, use, useState } from "react";
import { createPortal } from "react-dom";

import { hasPreviousAppModalPage } from "../sidebar/mainAppLocation";
import { Button } from "../ui/button";
import { SettingsScopeMenus } from "./SettingsScopeMenus";
import { SETTINGS_DETAIL_PAGE_PARENTS, settingsPageTitle } from "./settingsSearch";

const TITLE_CLASS_NAME = "min-w-0 truncate text-xl font-semibold text-foreground";

interface HeaderSlots {
  readonly title: HTMLElement | null;
  readonly scope: HTMLElement | null;
  readonly actions: HTMLElement | null;
}

const HeaderSlotsContext = createContext<HeaderSlots | null>(null);

function BackButton({ className, onClick }: { className?: string; onClick: () => void }) {
  const gt = useGT();
  return (
    <span className={className}>
      <Button
        size="icon"
        variant="ghost-muted"
        aria-label={gt({ context: "button, returns to the previous page" })`Back`}
        onClick={onClick}
      >
        <ArrowLeftIcon />
      </Button>
    </span>
  );
}

function useSettingsBack(parent: string) {
  const router = useRouter();
  const navigate = useNavigate();
  return () => {
    if (hasPreviousAppModalPage(router)) router.history.back();
    else void navigate({ to: parent, hash: "", replace: true });
  };
}

/** Back from an item to the list it is in. `showList` runs when the item was opened directly. */
export function useLeaveSettingsDetail(showList: () => void) {
  const router = useRouter();
  return () => {
    if (router.state.location.state.settingsDetail) router.history.back();
    else showList();
  };
}

/** Frames every settings page, so its title, scope, actions and close button never move. */
export function SettingsPageFrame({
  pathname,
  close,
  children,
}: {
  pathname: string;
  close?: ReactNode;
  children: ReactNode;
}) {
  const m = useMessages();
  const [title, setTitle] = useState<HTMLElement | null>(null);
  const [scope, setScope] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const detailParent = SETTINGS_DETAIL_PAGE_PARENTS[pathname];
  const goBack = useSettingsBack(detailParent ?? "/settings");
  return (
    <HeaderSlotsContext value={{ title, scope, actions }}>
      <header className="@container/settings-header shrink-0">
        <div className="flex min-h-14 flex-wrap items-center gap-x-2 ps-2 pe-2 md:ps-10 md:pe-3">
          {/* A page that opens a detail of its own puts its back button and title here. */}
          <div ref={setTitle} className="peer/title min-w-0 flex-1 empty:hidden md:min-w-32" />
          <div className="flex min-w-0 flex-1 items-center gap-1 peer-[:not(:empty)]/title:hidden md:min-w-max">
            <BackButton
              className={detailParent ? "shrink-0 md:-ms-9" : "shrink-0 md:hidden"}
              onClick={goBack}
            />
            <h1 className={TITLE_CLASS_NAME}>{m(settingsPageTitle(pathname))}</h1>
          </div>
          <SettingsScopeMenus pathname={pathname} />
          <div ref={setScope} className="contents" />
          <div className="flex h-14 shrink-0 items-center gap-2">
            <div ref={setActions} className="contents" />
            {close}
          </div>
        </div>
      </header>
      {children}
    </HeaderSlotsContext>
  );
}

/** What a page adds to the frame's header. Without a frame it renders above the page. */
export function SettingsPageHeaderContent({
  title,
  onBack,
  scope,
  actions,
}: {
  title?: ReactNode;
  onBack?: () => void;
  scope?: ReactNode;
  actions?: ReactNode;
}) {
  const slots = use(HeaderSlotsContext);
  const heading =
    title === undefined ? null : (
      <div className="flex min-w-0 items-center gap-1">
        {onBack ? <BackButton className="shrink-0 md:-ms-9" onClick={onBack} /> : null}
        <h1 className={TITLE_CLASS_NAME}>{title}</h1>
      </div>
    );
  if (slots === null) {
    return heading || scope || actions ? (
      <div className="flex items-center justify-between gap-2">
        {heading}
        {scope}
        {actions}
      </div>
    ) : null;
  }
  return (
    <>
      {slots.title && heading ? createPortal(heading, slots.title) : null}
      {slots.scope && scope ? createPortal(scope, slots.scope) : null}
      {slots.actions && actions ? createPortal(actions, slots.actions) : null}
    </>
  );
}
