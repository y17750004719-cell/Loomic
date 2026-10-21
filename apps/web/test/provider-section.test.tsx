// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProviderSection } from "@/components/provider-section";

const fetchProviderSettings = vi.hoisted(() => vi.fn());
const updateProviderSettings = vi.hoisted(() => vi.fn());
const deleteProviderConnection = vi.hoisted(() => vi.fn());
const fetchAvailableModels = vi.hoisted(() => vi.fn());
const updateProviderConnection = vi.hoisted(() => vi.fn());
const showToast = vi.hoisted(() => vi.fn());

vi.mock("@/lib/provider-settings-api", () => ({
  fetchProviderSettings,
  updateProviderSettings,
  deleteProviderConnection,
  fetchAvailableModels,
  updateProviderConnection,
}));

vi.mock("@/components/toast", () => ({
  useToast: () => ({ success: showToast, error: showToast, toast: showToast }),
}));

describe("ProviderSection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fetchProviderSettings.mockResolvedValue({
      providers: [
        {
          providerId: "change2pro",
          connectionId: "chat-responses",
          protocol: "responses",
          baseUrl: "https://api.example/v1",
          capabilities: ["chat"],
          models: ["gpt-6-sol"],
          enabled: true,
          hasKey: true,
          keyPreview: "secret-k********1234",
        },
        {
          providerId: "change2pro",
          connectionId: "image-openai",
          protocol: "openai-image",
          baseUrl: "https://api.example/v1",
          capabilities: ["image"],
          models: ["gpt-image-2"],
          enabled: true,
          hasKey: true,
          keyPreview: "img***et",
        },
      ],
    });
    updateProviderSettings.mockImplementation(async () =>
      fetchProviderSettings(),
    );
    fetchAvailableModels.mockResolvedValue({
      total: 3,
      models: {
        chat: ["gpt-6-sol", "new-chat"],
        image: ["flux-pro"],
        video: [],
      },
      raw: ["gpt-6-sol", "new-chat", "flux-pro"],
      failures: [],
    });
    updateProviderConnection.mockImplementation(
      async (_token, connectionId, { models }) => {
        const { providers } = await fetchProviderSettings();
        return {
          providers: providers.map(
            (connection: { connectionId: string; models: string[] }) =>
              connection.connectionId === connectionId
                ? { ...connection, models }
                : connection,
          ),
        };
      },
    );
  });

  afterEach(cleanup);

  it("groups connections by provider and shows the selected provider's connections", async () => {
    render(<ProviderSection />);

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /change2pro/i }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("2 connections")).toBeInTheDocument();
    expect(screen.getByText("chat-responses")).toBeInTheDocument();
    expect(screen.getByText("image-openai")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /add connection/i }),
    ).toBeInTheDocument();
  });

  it("shows the saved preview and never submits it as a replacement key", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );

    const input = screen.getByLabelText("API Key");
    expect(input).toHaveValue("secret-k********1234");
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Clear API key" })).toBeEnabled();

    await user.click(input);
    expect(input).toHaveValue("");
    await user.tab();
    expect(input).toHaveValue("secret-k********1234");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateProviderSettings).toHaveBeenCalledOnce());
    const patch = updateProviderSettings.mock.calls[0]?.[1][0];
    expect(patch).not.toHaveProperty("apiKey");
    expect(patch).not.toHaveProperty("clearApiKey");
  });

  it("submits only the newly typed key when replacing a saved key", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );

    const input = screen.getByLabelText("API Key");
    await user.type(input, "new-secret-key-456");
    expect(input).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateProviderSettings).toHaveBeenCalledOnce());
    expect(updateProviderSettings.mock.calls[0]?.[1][0]).toMatchObject({
      apiKey: "new-secret-key-456",
    });
    expect(updateProviderSettings.mock.calls[0]?.[1][0]).not.toHaveProperty(
      "clearApiKey",
    );
  });

  it("can clear a previously saved key without typing a new one", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );

    await user.click(screen.getByRole("button", { name: "Clear API key" }));
    expect(screen.getByLabelText("API Key")).toHaveValue("");
    expect(
      screen.getByRole("button", { name: "Clear API key" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateProviderSettings).toHaveBeenCalledOnce());
    const patch = updateProviderSettings.mock.calls[0]?.[1][0];
    expect(patch).toMatchObject({ clearApiKey: true });
    expect(patch).not.toHaveProperty("apiKey");
  });

  it("starts new connections with an empty key instead of another connection's preview", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: /add connection/i }),
    );

    expect(screen.getByLabelText("API Key")).toHaveValue("");
    expect(
      screen.getByRole("button", { name: "Clear API key" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Fetch Models" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Fetch Models" }),
    ).toHaveAttribute("title", "Please save this connection first");
    expect(screen.getByText(/No models configured/)).toBeInTheDocument();
    expect(
      screen.getByText("Advanced: Edit models manually").closest("details"),
    ).not.toHaveAttribute("open");
  });

  it("allows saving a new connection without models before discovery", async () => {
    const settings = await fetchProviderSettings();
    const created = {
      ...settings.providers[0],
      connectionId: "new-chat",
      models: [],
    };
    updateProviderSettings.mockResolvedValueOnce({
      providers: [...settings.providers, created],
    });
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: /add connection/i }),
    );
    await user.type(screen.getByLabelText("Connection ID"), "new-chat");
    await user.type(screen.getByLabelText("API Key"), "new-secret-key");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateProviderSettings).toHaveBeenCalledOnce());
    expect(updateProviderSettings.mock.calls[0]?.[1][0]).toMatchObject({
      connectionId: "new-chat",
      apiKey: "new-secret-key",
      models: [],
    });
    await user.click(
      await screen.findByRole("button", { name: "Edit new-chat" }),
    );
    expect(screen.getByRole("button", { name: "Fetch Models" })).toBeEnabled();
  });

  it("preselects current models on each fetch and saves only the final selection", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );
    await user.click(screen.getByText("Advanced: Edit models manually"));
    const models = screen.getByRole("textbox", { name: "Model IDs" });
    await user.type(models, ", manually-entered");
    const baseUrl = screen.getByLabelText("Base URL");
    await user.clear(baseUrl);
    await user.type(baseUrl, "https://unsaved.example/v1");
    await user.click(screen.getByRole("button", { name: "Fetch Models" }));
    expect(fetchAvailableModels).toHaveBeenCalledWith("local", {
      connectionId: "chat-responses",
    });
    const picker = await screen.findByRole("dialog", {
      name: "Select Models to Import",
    });
    expect(within(picker).getByText("chat-responses")).toBeInTheDocument();
    expect(
      within(picker).getByRole("checkbox", { name: /gpt-6-sol/ }),
    ).toBeChecked();
    await user.click(
      within(picker).getByRole("checkbox", { name: /gpt-6-sol/ }),
    );
    await user.click(screen.getByRole("checkbox", { name: "new-chat" }));
    await user.click(screen.getByRole("tab", { name: "Image Models (1)" }));
    await user.click(screen.getByRole("checkbox", { name: "flux-pro" }));
    await user.click(screen.getByRole("button", { name: "Import & Save (2)" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(updateProviderConnection).toHaveBeenCalledWith(
      "local",
      "chat-responses",
      { models: ["new-chat", "flux-pro"] },
    );
    expect(models).toHaveValue("new-chat, flux-pro");
    expect(baseUrl).toHaveValue("https://unsaved.example/v1");
    expect(
      within(screen.getByRole("region", { name: "Models" })).getByRole("list", {
        name: "Image Models",
      }),
    ).toHaveTextContent("flux-pro");
    expect(updateProviderSettings).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Fetch Models" }));
    const reopenedPicker = await screen.findByRole("dialog");
    expect(
      within(reopenedPicker).getByRole("checkbox", { name: /gpt-6-sol/ }),
    ).not.toBeChecked();
    expect(
      within(reopenedPicker).getByRole("checkbox", { name: /new-chat/ }),
    ).toBeChecked();
    await user.click(screen.getByRole("tab", { name: "Image Models (1)" }));
    expect(
      within(reopenedPicker).getByRole("checkbox", { name: /flux-pro/ }),
    ).toBeChecked();
    await user.click(
      within(reopenedPicker).getByRole("button", { name: "Cancel" }),
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("new-chat, flux-pro")).toBeInTheDocument();
  });

  it("scopes discovery to another connection of the same provider", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit image-openai" }),
    );
    await user.click(screen.getByRole("button", { name: "Fetch Models" }));
    expect(fetchAvailableModels).toHaveBeenCalledWith("local", {
      connectionId: "image-openai",
    });
    const picker = await screen.findByRole("dialog");
    expect(within(picker).getByText("image-openai")).toBeInTheDocument();
  });

  it("updates categories while editing and only persists clearing on Save", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );
    await user.click(screen.getByText("Advanced: Edit models manually"));
    await user.type(
      screen.getByRole("textbox", { name: "Model IDs" }),
      ", nano-banana-2.1, sora-turbo, custom-model-123",
    );
    const models = screen.getByRole("region", { name: "Models" });
    expect(
      within(models).getByRole("heading", { name: "Chat Models (2)" }),
    ).toBeInTheDocument();
    expect(
      within(models).getByRole("list", { name: "Image Models" }),
    ).toHaveTextContent("nano-banana-2.1");
    expect(
      within(models).getByRole("list", { name: "Video Models" }),
    ).toHaveTextContent("sora-turbo");
    await user.click(screen.getByRole("button", { name: "Clear all models" }));
    expect(screen.getByRole("textbox", { name: "Model IDs" })).toHaveValue("");
    expect(screen.getByText(/No models configured/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Clear all models" }),
    ).toBeDisabled();
    expect(updateProviderSettings).not.toHaveBeenCalled();
    expect(updateProviderConnection).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateProviderSettings).toHaveBeenCalledOnce());
    expect(updateProviderSettings.mock.calls[0]?.[1][0]).toMatchObject({
      connectionId: "chat-responses",
      models: [],
    });
  });

  it("shows fetching state and prevents duplicate requests", async () => {
    const user = userEvent.setup();
    let finish: (value: unknown) => void = () => {};
    fetchAvailableModels.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );
    await user.click(screen.getByRole("button", { name: "Fetch Models" }));
    expect(screen.getByRole("button", { name: "Fetching..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await act(async () =>
      finish({
        total: 0,
        models: { chat: [], image: [], video: [] },
        raw: [],
        failures: [],
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No models found",
    );
    expect(screen.getByRole("button", { name: "Fetch Models" })).toBeEnabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes with Escape or the backdrop and returns focus to Fetch Models", async () => {
    const user = userEvent.setup();
    const { baseElement } = render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );
    const fetchButton = screen.getByRole("button", { name: "Fetch Models" });
    await user.click(fetchButton);
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(fetchButton).toHaveFocus();
    });

    await user.click(fetchButton);
    await screen.findByRole("dialog");
    const backdrop = baseElement.querySelector<HTMLElement>(
      '[data-slot="dialog-overlay"]',
    );
    expect(backdrop).not.toBeNull();
    if (backdrop) await user.click(backdrop);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(updateProviderConnection).not.toHaveBeenCalled();
  });

  it("disables fetching for a saved connection without a key", async () => {
    const settings = await fetchProviderSettings();
    settings.providers[0].hasKey = false;
    settings.providers[0].keyPreview = "";
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );
    expect(screen.getByRole("button", { name: "Fetch Models" })).toBeDisabled();
    expect(fetchAvailableModels).not.toHaveBeenCalled();
  });

  it("disables fetching when the saved key has been cleared", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );
    expect(screen.getByRole("button", { name: "Fetch Models" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Clear API key" }));
    expect(screen.getByRole("button", { name: "Fetch Models" })).toBeDisabled();
    expect(fetchAvailableModels).not.toHaveBeenCalled();
  });

  it("shows fetch errors and allows retrying", async () => {
    const user = userEvent.setup();
    fetchAvailableModels.mockRejectedValueOnce(
      new Error("Request timed out after 10 seconds."),
    );
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );
    await user.click(screen.getByRole("button", { name: "Fetch Models" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("timed out");
    expect(showToast).toHaveBeenCalledWith(
      "Request timed out after 10 seconds.",
    );
    await user.click(screen.getByRole("button", { name: "Fetch Models" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the picker and selection when saving fails", async () => {
    const user = userEvent.setup();
    updateProviderConnection.mockRejectedValueOnce(
      new Error("Failed to save models."),
    );
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );
    await user.click(screen.getByRole("button", { name: "Fetch Models" }));
    expect(
      await screen.findByRole("checkbox", { name: /gpt-6-sol/ }),
    ).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Import & Save (1)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Failed to save models.",
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /gpt-6-sol/ })).toBeChecked();
    expect(
      screen.getByRole("button", { name: "Import & Save (1)" }),
    ).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Import & Save (1)" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(updateProviderConnection).toHaveBeenCalledTimes(2);
    expect(updateProviderConnection).toHaveBeenLastCalledWith(
      "local",
      "chat-responses",
      { models: ["gpt-6-sol"] },
    );
  });
});
