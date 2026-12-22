import {
  NAVIGATION_ENTRY_LABELS,
  OPTIONAL_NAVIGATION_ENTRIES,
} from "@t3tools/client-runtime/navigation-entries";
import { useGT, useMessages } from "gt-react";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { Switch } from "../ui/switch";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function SidebarNavigationSettings() {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const [hidden, setHidden] = useHiddenNavigationEntries();
  return OPTIONAL_NAVIGATION_ENTRIES.map((entry, index) => {
    const label = m(NAVIGATION_ENTRY_LABELS[entry]);
    const title = gt`${{ page: label }} in the sidebar`;
    return (
      <SettingsRow
        key={entry}
        {...(index === 0 ? { id: setting("navigation-entries").id } : {})}
        title={title}
        devicePreference
        control={
          <Switch
            checked={!hidden.includes(entry)}
            onCheckedChange={(checked) =>
              setHidden((current) =>
                checked ? current.filter((value) => value !== entry) : [...current, entry],
              )
            }
            aria-label={title}
          />
        }
      />
    );
  });
}
