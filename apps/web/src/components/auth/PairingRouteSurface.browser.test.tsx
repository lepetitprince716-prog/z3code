import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { PairingRouteSurface } from "./PairingRouteSurface";

const auth = vi.hoisted(() => ({
  linkCode: null as string | null,
  submit: vi.fn<(code: string) => Promise<void>>(),
}));
vi.mock(import("../../environments/primary"), async (original) => ({
  ...(await original()),
  peekPairingTokenFromUrl: () => auth.linkCode,
  stripPairingTokenFromUrl: () => auth.linkCode,
  submitServerAuthCredential: auth.submit as never,
}));

const code = () => page.getByRole("textbox", { name: "Pairing code" });

it("keeps the code of a link that failed, so it can be tried again", async () => {
  auth.linkCode = "LINK-CODE";
  auth.submit.mockReset().mockRejectedValueOnce(new Error("Couldn't reach this workstation."));
  const onAuthenticated = vi.fn();
  await using _screen = await render(<PairingRouteSurface onAuthenticated={onAuthenticated} />);

  await expect.element(page.getByRole("alert")).toMatchTextContent(/Couldn't reach/);
  await expect.element(code()).toHaveValue("LINK-CODE");

  auth.submit.mockResolvedValueOnce();
  await userEvent.click(page.getByRole("button", { name: "Pair" }));
  await vi.waitFor(() => expect(onAuthenticated).toHaveBeenCalledOnce());
  expect(auth.submit.mock.calls).toEqual([["LINK-CODE"], ["LINK-CODE"]]);
});

it("takes the code from the keyboard alone, also after a wrong one", async () => {
  auth.linkCode = null;
  const answer = Promise.withResolvers<void>();
  auth.submit.mockReset().mockReturnValueOnce(answer.promise);
  await using _screen = await render(<PairingRouteSurface onAuthenticated={() => {}} />);

  await expect.element(code()).toHaveFocus();
  await userEvent.keyboard("WRONG{Enter}");
  await expect.element(page.getByRole("button", { name: /Pairing…/ })).toBeVisible();
  await expect.element(code()).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(auth.submit).toHaveBeenCalledOnce();

  answer.reject(new Error("That pairing code did not work."));
  await expect.element(page.getByRole("alert")).toBeVisible();
  await expect.element(code()).toHaveFocus();
  // The wrong code is selected, so typing replaces it.
  await userEvent.keyboard("RIGHT");
  await expect.element(code()).toHaveValue("RIGHT");
});
