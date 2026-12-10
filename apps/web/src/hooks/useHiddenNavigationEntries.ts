import { OPTIONAL_NAVIGATION_ENTRIES } from "@t3tools/client-runtime/navigation-entries";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "./useLocalStorage";

type NavigationEntry = (typeof OPTIONAL_NAVIGATION_ENTRIES)[number];

// Stored lists can still name entries of pages this build no longer has.
const HiddenNavigationEntries = Schema.Array(Schema.String);
const DEFAULT_HIDDEN_ENTRIES: typeof HiddenNavigationEntries.Type = [];

const isNavigationEntry = (entry: string): entry is NavigationEntry =>
  (OPTIONAL_NAVIGATION_ENTRIES as ReadonlyArray<string>).includes(entry);

export function useHiddenNavigationEntries() {
  const [stored, setStored] = useLocalStorage(
    "t3code.hiddenNavigationEntries",
    DEFAULT_HIDDEN_ENTRIES,
    HiddenNavigationEntries,
  );
  return [stored.filter(isNavigationEntry), setStored] as const;
}
