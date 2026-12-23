import { requestWorkspaceFocus } from "../../lib/workspaceFocus";

/** Marks a list row that focus can move to by its id. */
export const settingsItemProps = (id: string) => ({ "data-settings-item": id });

/** Marks the button that takes focus once a list is empty. */
export const SETTINGS_ADD_PROPS = { "data-settings-add": "" };

export function focusSettingsItem(id: string | undefined) {
  requestWorkspaceFocus({
    area: "settings",
    selector:
      id === undefined ? "[data-settings-add]" : `[data-settings-item="${CSS.escape(id)}"] button`,
  });
}

/** Call before removing an item. The result moves focus to the row that takes its place. */
export function focusAfterRemoving(id: string): () => void {
  const items = Array.from(
    document.querySelectorAll<HTMLElement>("[data-settings-item]"),
    (row) => row.dataset.settingsItem,
  );
  const index = items.indexOf(id);
  const next = items[index + 1] ?? items[index - 1];
  return () => focusSettingsItem(next);
}
