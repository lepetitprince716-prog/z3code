import { userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { ProviderEnvironmentSection } from "./ProviderInstanceCard";

describe("ProviderEnvironmentSection", () => {
  it("does not duplicate a published row on the sibling reseed", async () => {
    const onChange = vi.fn();
    await using screen = await render(
      <ProviderEnvironmentSection environment={[]} onChange={onChange} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Add variable" }));
    await userEvent.fill(
      screen.getByRole("textbox", { name: "Environment variable name 1" }),
      "STORE_ME",
    );
    await userEvent.fill(screen.getByLabelText("Environment variable value 1"), "work");
    await userEvent.tab();
    expect(onChange).toHaveBeenLastCalledWith([{ name: "STORE_ME", value: "work" }]);

    await userEvent.click(screen.getByRole("button", { name: "Add variable" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: "Environment variable name 2" }),
      "UNPUBLISHED_ONE",
    );

    await screen.rerender(
      <ProviderEnvironmentSection
        environment={[{ name: "STORE_ME", value: "updated" }]}
        onChange={onChange}
      />,
    );

    await expect
      .element(screen.getByRole("textbox", { name: "Environment variable name 1" }))
      .toHaveValue("STORE_ME");
    await expect
      .element(screen.getByRole("textbox", { name: "Environment variable name 2" }))
      .toHaveValue("UNPUBLISHED_ONE");
  });

  it("saves the other variables while one is refused, and says why that one is not", async () => {
    const onChange = vi.fn();
    await using screen = await render(
      <ProviderEnvironmentSection
        environment={[{ name: "LOG_LEVEL", value: "info" }]}
        onChange={onChange}
      />,
    );
    const add = screen.getByRole("button", { name: "Add variable" });
    await userEvent.click(add);
    const name = screen.getByRole("textbox", { name: "Environment variable name 2" });
    await expect.element(name).toHaveFocus();
    await userEvent.keyboard("OPENAI_API_KEY{Tab}");
    await expect.element(name).toHaveAccessibleDescription(/^Not saved\. z3code keeps no keys/);
    const value = screen.getByLabelText("Environment variable value 2");
    await expect.element(value).toHaveFocus();
    await expect.element(value).toHaveAttribute("readonly");

    await userEvent.fill(screen.getByLabelText("Environment variable value 1"), "debug");
    await userEvent.tab();
    expect(onChange).toHaveBeenLastCalledWith([{ name: "LOG_LEVEL", value: "debug" }]);

    await userEvent.fill(name, "2FAST");
    await userEvent.tab();
    await expect.element(name).toHaveAccessibleDescription(/^Not saved\. Use only letters/);

    await userEvent.click(
      screen.getByRole("button", { name: "Remove environment variable 2FAST" }),
    );
    await expect.element(add).toHaveFocus();
  });

  it("refuses the row that takes a name another row has, whichever comes first", async () => {
    const onChange = vi.fn();
    await using screen = await render(
      <ProviderEnvironmentSection
        environment={[
          { name: "LOG_LEVEL", value: "info" },
          { name: "REGION", value: "north" },
        ]}
        onChange={onChange}
      />,
    );
    const first = screen.getByRole("textbox", { name: "Environment variable name 1" });
    const second = screen.getByRole("textbox", { name: "Environment variable name 2" });
    await userEvent.fill(first, "REGION");
    await userEvent.tab();
    await expect
      .element(first)
      .toHaveAccessibleDescription("Not saved. Another row already sets REGION.");
    await expect.element(second).not.toHaveAttribute("aria-invalid", "true");
    expect(onChange).toHaveBeenLastCalledWith([{ name: "REGION", value: "north" }]);

    await userEvent.fill(second, "ZONE");
    await userEvent.tab();
    await expect.element(first).not.toHaveAttribute("aria-invalid", "true");
    expect(onChange).toHaveBeenLastCalledWith([
      { name: "REGION", value: "info" },
      { name: "ZONE", value: "north" },
    ]);
  });
});
