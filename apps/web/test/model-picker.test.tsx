// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ModelPicker } from "@/components/model-picker";

const models = {
  chat: ["existing-chat", "new-chat"],
  image: ["flux-pro", "dall-e-3"],
  video: [],
};

afterEach(cleanup);

describe("ModelPicker", () => {
  it("preselects existing models, keeps selections across tabs and imports only the selected models", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <ModelPicker
        models={models}
        failures={[{ connectionId: "offline", message: "HTTP 503" }]}
        existingModels={["existing-chat", "unlisted-model"]}
        connectionId="image-openai"
        onSave={onSave}
        onClose={onClose}
      />,
    );
    expect(
      screen.getByRole("checkbox", { name: /existing-chat/ }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "new-chat" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("button", { name: "Import & Save (1)" }),
    ).toBeEnabled();
    expect(
      screen.getByText("This will replace the current models list."),
    ).toBeInTheDocument();
    expect(screen.getByText(/offline \(HTTP 503\)/)).toBeInTheDocument();
    expect(screen.getByText("image-openai")).toBeInTheDocument();
    expect(screen.getByText("Selected: 1 model(s)")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select All" }));
    expect(screen.getByText("Selected: 2 model(s)")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Image Models (2)" }));
    await user.click(screen.getByRole("button", { name: "Select All" }));
    expect(screen.getByText("Selected: 4 model(s)")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Deselect All" }));
    expect(screen.getByText("Selected: 2 model(s)")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Chat Models (2)" }));
    await user.click(screen.getByRole("checkbox", { name: /existing-chat/ }));
    await user.click(screen.getByRole("tab", { name: "Video Models (0)" }));
    expect(screen.getByText("No video models found.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Import & Save (1)" }));
    expect(onSave).toHaveBeenCalledExactlyOnceWith(["new-chat"]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps existing models across categories when adding new models", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <ModelPicker
        models={models}
        failures={[]}
        existingModels={["existing-chat", "dall-e-3"]}
        onSave={onSave}
        onClose={onClose}
      />,
    );
    expect(screen.getByText("Selected: 2 model(s)")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "new-chat" }));
    await user.click(screen.getByRole("tab", { name: "Image Models (2)" }));
    expect(screen.getByRole("checkbox", { name: /dall-e-3/ })).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "flux-pro" }),
    ).not.toBeChecked();
    await user.click(screen.getByRole("checkbox", { name: "flux-pro" }));
    await user.click(screen.getByRole("button", { name: "Import & Save (4)" }));
    expect(onSave).toHaveBeenCalledExactlyOnceWith([
      "existing-chat",
      "dall-e-3",
      "new-chat",
      "flux-pro",
    ]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("supports keyboard tab navigation and Escape dismissal without saving", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSave = vi.fn();
    render(
      <ModelPicker
        models={models}
        failures={[]}
        existingModels={[]}
        onSave={onSave}
        onClose={onClose}
      />,
    );
    await waitFor(() =>
      expect(
        screen.getByRole("textbox", { name: "Search models" }),
      ).toHaveFocus(),
    );
    const chatTab = screen.getByRole("tab", { name: "Chat Models (2)" });
    await user.click(chatTab);
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Image Models (2)" })).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(
        screen.getByRole("tab", { name: "Image Models (2)" }),
      ).toHaveAttribute("aria-selected", "true"),
    );
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("disables empty imports and locks dismissal and selection while saving", async () => {
    const user = userEvent.setup();
    let finish: () => void = () => {};
    const onSave = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const onClose = vi.fn();
    render(
      <ModelPicker
        models={models}
        failures={[]}
        existingModels={[]}
        onSave={onSave}
        onClose={onClose}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Import & Save (0)" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "new-chat" }));
    await user.click(screen.getByRole("button", { name: "Import & Save (1)" }));
    expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "new-chat" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Close" }),
    ).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(onSave).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
