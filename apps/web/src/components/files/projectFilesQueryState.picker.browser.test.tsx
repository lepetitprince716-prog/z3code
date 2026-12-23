import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, ThreadId, type ProjectSearchEntriesResult } from "@t3tools/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

const searches = vi.hoisted(() => ({
  atoms: new Map<string, unknown>(),
  requested: [] as string[],
}));

const connection = vi.hoisted(() => ({ disconnected: null as string | null }));

const primaryEnvironmentId = EnvironmentId.make("primary");
const activeThreadRef = {
  environmentId: primaryEnvironmentId,
  threadId: ThreadId.make("thread-1"),
} as const;

vi.mock(import("../../hooks/useActiveProjectTarget"), () => ({
  useActiveProjectTarget: () => ({
    environmentId: primaryEnvironmentId,
    cwd: "/repo",
    projectName: "demo-app",
    threadRef: activeThreadRef,
  }),
}));
vi.mock(import("../../state/filesystem"), async (original) => ({
  ...(await original()),
  useFilesystemReadAccess: () => ({
    canReadFiles: true,
    isPending: false,
    error: null,
    disconnected: connection.disconnected,
  }),
}));
vi.mock(import("../../state/projects"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    projectEnvironment: {
      ...actual.projectEnvironment,
      searchEntries: ((target: { input: { query: string } }) => {
        searches.requested.push(target.input.query);
        return searches.atoms.get(target.input.query);
      }) as unknown as typeof actual.projectEnvironment.searchEntries,
    },
  };
});

import { render } from "../../../test/render";
import { useRightPanelStore } from "../../rightPanelStore";
import { ProjectFilePicker } from "./ProjectFilePicker";

function searchAtom(query: string) {
  const atom = Atom.make<AsyncResult.AsyncResult<ProjectSearchEntriesResult, Error>>(
    AsyncResult.initial(true),
  ).pipe(Atom.keepAlive);
  searches.atoms.set(query, atom);
  return atom;
}

function fileResults(...paths: ReadonlyArray<string>) {
  return AsyncResult.success({
    entries: paths.map((path) => ({ path, kind: "file" as const })),
    truncated: false,
  });
}

function resetSearches() {
  searches.atoms.clear();
  searches.requested.length = 0;
  return AtomRegistry.make();
}

describe("useProjectFilePickerQuery", () => {
  it("opens a clicked file but not a highlighted file while a newer search loads", async () => {
    const registry = resetSearches();
    const initial = searchAtom("");
    const searchStarted = Promise.withResolvers<void>();
    searches.atoms.set(
      "d",
      Atom.make(() => {
        searchStarted.resolve();
        return AsyncResult.initial<ProjectSearchEntriesResult, Error>(true);
      }),
    );
    const setOpen = vi.fn();
    registry.set(initial, fileResults("src/alpha.ts", "src/beta.ts"));

    // Isolated picker test; no router navigation is exercised.
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <ProjectFilePicker setOpen={setOpen} />
      </RegistryContext.Provider>,
      { router: false },
    );
    using openFile = vi
      .spyOn(useRightPanelStore.getState(), "openFile")
      .mockImplementation(() => {});

    const search = screen.getByPlaceholder("Search files…");
    await userEvent.type(search, "d");
    await searchStarted.promise;
    await userEvent.keyboard("{ArrowDown}");
    await expect
      .element(screen.getByRole("option", { name: /beta\.ts/ }))
      .toHaveAttribute("data-highlighted");

    await userEvent.keyboard("{Enter}");
    expect(openFile).not.toHaveBeenCalled();
    expect(setOpen).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("option", { name: /alpha\.ts/ }));
    expect(openFile).toHaveBeenCalledExactlyOnceWith(activeThreadRef, "src/alpha.ts");
    expect(setOpen).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("opens the highlighted file on Enter after navigating while a narrower search loads", async () => {
    const registry = resetSearches();
    const initial = searchAtom("");
    const narrowedMulti = searchAtom("d");
    const narrowedSingle = searchAtom("de");
    const setOpen = vi.fn();

    // Isolated picker test; no router navigation is exercised.
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <ProjectFilePicker setOpen={setOpen} />
      </RegistryContext.Provider>,
      { router: false },
    );
    using openFile = vi
      .spyOn(useRightPanelStore.getState(), "openFile")
      .mockImplementation(() => {});

    await vi.waitFor(() => expect(searches.requested).toContain(""));
    registry.set(initial, fileResults("src/alpha.ts", "src/beta.ts", "src/gamma.ts"));
    await expect.element(screen.getByRole("option", { name: /beta\.ts/ })).toBeVisible();

    const search = screen.getByPlaceholder("Search files…");
    await userEvent.type(search, "d");
    await userEvent.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(searches.requested).toContain("d"));

    registry.set(narrowedMulti, fileResults("src/alpha.ts", "src/delta.ts"));
    await expect
      .element(screen.getByRole("option", { name: /delta\.ts/ }))
      .toHaveAttribute("data-active", "true");

    await userEvent.type(search, "e");
    await userEvent.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(searches.requested).toContain("de"));

    registry.set(narrowedSingle, fileResults("src/delta.ts"));
    await expect
      .element(screen.getByRole("option", { name: /delta\.ts/ }))
      .toHaveAttribute("data-active", "true");

    await userEvent.keyboard("{Enter}");
    expect(openFile).toHaveBeenCalledWith(activeThreadRef, "src/delta.ts");
    expect(setOpen).toHaveBeenCalledWith(false);
  });

  it("says the workstation is reconnecting instead of how the request failed", async () => {
    const registry = resetSearches();
    registry.set(searchAtom(""), AsyncResult.fail(new Error("POST http://127.0.0.1/rpc 503")));
    connection.disconnected = "Reconnecting…";
    try {
      await using screen = await render(
        <RegistryContext.Provider value={registry}>
          <ProjectFilePicker setOpen={vi.fn()} />
        </RegistryContext.Provider>,
        { router: false },
      );
      await expect.element(screen.getByText("Reconnecting…")).toBeVisible();
      expect(document.body.textContent).not.toContain("503");
    } finally {
      connection.disconnected = null;
    }
  });
});
