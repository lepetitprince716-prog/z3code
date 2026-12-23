import { create } from "zustand";

/** The list row whose menu is open. A menu's sheet or a moved pointer would leave it unmarked. */
const useOpenRowMenuStore = create<{ rowId: string | null }>(() => ({ rowId: null }));

export function useRowMenuOpen(rowId: string): boolean {
  return useOpenRowMenuStore((state) => state.rowId === rowId);
}

/** Marks the row for as long as `showMenu` runs. */
export async function withRowMenuOpen<T>(rowId: string, showMenu: () => Promise<T>): Promise<T> {
  const open = { rowId };
  useOpenRowMenuStore.setState(open, true);
  try {
    return await showMenu();
  } finally {
    // Another menu may have taken over, also one of the same row.
    if (useOpenRowMenuStore.getState() === open) useOpenRowMenuStore.setState({ rowId: null });
  }
}
