import { createContext, use } from "react";

/** Where popups render, for controls shown in a window of their own. This page's body otherwise. */
export const PopupContainer = createContext<HTMLElement | undefined>(undefined);

export const usePopupContainer = () => use(PopupContainer);
