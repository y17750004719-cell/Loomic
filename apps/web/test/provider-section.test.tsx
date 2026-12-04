// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProviderSection } from "@/components/provider-section";

const fetchProviderSettings = vi.hoisted(() => vi.fn());
const createProviderConnection = vi.hoisted(() => vi.fn());
const updateProviderSettings = vi.hoisted(() => vi.fn());
const deleteProviderConnection = vi.hoisted(() => vi.fn());
const fetchAvailableModels = vi.hoisted(() => vi.fn());
const fetchModelsFromTemporaryConnection = vi.hoisted(() => vi.fn());
const updateProviderConnection = vi.hoisted(() => vi.fn());
const showToast = vi.hoisted(() => vi.fn());

vi.mock("@/lib/provider-settings-api", () => ({
  fetchProviderSettings,
  createProviderConnection,
  updateProviderSettings,
  deleteProviderConnection,
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection,
  updateProviderConnection,
}));

vi.mock("@/components/toast", () => ({
  useToast: () => ({ success: showToast, error: showToast, toast: showToast }),
}));

describe("ProviderSection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fetchProviderSettings.mockResolvedValue({
      builtinProviderIds: ["deepseek", "ZHENZHEN"],
      providers: [
        {
          providerId: "change2pro",
          connectionId: "chat-responses",
          displayName: "C2P",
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
          models: ["gpt-image-2", "seedream-v5.5"],
          enabled: true,
          hasKey: true,
          keyPreview: "img***et",
        },
      ],
    });
    updateProviderSettings.mockImplementation(async () =>
      fetchProviderSettings(),
    );
    const discoveredModels = {
      total: 3,
      models: {
        chat: ["gpt-6-sol", "new-chat"],
        image: ["flux-pro"],
        video: [],
      },
      raw: ["gpt-6-sol", "new-chat", "flux-pro"],
      failures: [],
    };
    fetchAvailableModels.mockResolvedValue(discoveredModels);
    fetchModelsFromTemporaryConnection.mockResolvedValue(discoveredModels);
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

  it("lets a connection declare chat, image and video API capabilities", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );
    await user.selectOptions(
      screen.getByLabelText("Capabilities"),
      "chat,image,video",
    );
    expect(screen.getByLabelText("Capabilities")).toHaveValue(
      "chat,image,video",
    );
    expect(
      screen.getByText(
        "API capabilities. Model categories can be overridden below.",
      ),
    ).toBeInTheDocument();
  });

  it("renders one unique base-model datalist for a multi-model connection", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit image-openai" }),
    );
    const datalists = document.querySelectorAll("datalist");
    expect(datalists).toHaveLength(1);
    const datalistId = datalists[0]?.id;
    expect(datalistId).toBeTruthy();
    expect(
      document.querySelectorAll(`[list="${datalistId}"]`).length,
    ).toBeGreaterThan(1);
  });

  it("keeps ZHENZHEN visible and saves image settings with disabled chat and video connections", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: /ZHENZHEN Not configured/ }),
    );
    expect(
      screen.getByRole("heading", { name: "ZHENZHEN" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Chat protocol")).not.toBeInTheDocument();
    expect(
      screen.getByText("API base URL: https://api.seedance.nz/v1"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Enable ZHENZHEN for images"),
    ).not.toBeChecked();
    expect(
      screen.queryByRole("button", { name: "Delete" }),
    ).not.toBeInTheDocument();
    for (const name of ["Async image generation", "Async video generation"]) {
      expect(screen.getByLabelText(name)).toBeChecked();
      expect(screen.getByLabelText(name)).toBeDisabled();
    }
    await user.type(screen.getByLabelText("API key"), "new-zhenzhen-key");
    await user.click(screen.getByLabelText("Enable ZHENZHEN for images"));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateProviderSettings).toHaveBeenCalledOnce());
    expect(updateProviderSettings.mock.calls[0]?.[1]).toEqual([
      {
        providerId: "ZHENZHEN",
        connectionId: "z-image",
        protocol: "openai-image",
        baseUrl: "https://api.seedance.nz/v1",
        capabilities: ["image"],
        enabled: true,
        models: [
          "zhenzhen-image-g-v2.6-sunburst",
          "zhenzhen-image-g-v2.6-lowprice",
          "zhenzhen-image-g-v2.6-flare",
        ],
        apiKey: "new-zhenzhen-key",
      },
      {
        providerId: "ZHENZHEN",
        connectionId: "z-chat",
        protocol: "chat-completions",
        baseUrl: "https://api.seedance.nz/v1",
        capabilities: ["chat"],
        models: [],
        enabled: false,
        apiKey: "new-zhenzhen-key",
      },
      {
        providerId: "ZHENZHEN",
        connectionId: "z-video",
        protocol: "openai-video",
        baseUrl: "https://api.seedance.nz/v1",
        capabilities: ["video"],
        models: [],
        enabled: false,
        apiKey: "new-zhenzhen-key",
      },
    ]);
  });

  it("uses the backend provider catalog and restores the plugin entry only after enabling", async () => {
    const user = userEvent.setup();
    fetchProviderSettings.mockResolvedValueOnce({
      builtinProviderIds: ["deepseek"],
      providers: [],
    });
    fetchProviderSettings.mockResolvedValue({
      builtinProviderIds: ["deepseek", "ZHENZHEN"],
      providers: [
        {
          providerId: "ZHENZHEN",
          connectionId: "z-video",
          protocol: "openai-video",
          baseUrl: "https://api.seedance.nz/v1",
          capabilities: ["video"],
          models: ["MiniMax-H3"],
          enabled: true,
          hasKey: true,
          keyPreview: "********",
          isBuiltin: true,
        },
      ],
    });
    const first = render(<ProviderSection />);
    await screen.findByLabelText("Enable DeepSeek for chat");
    expect(screen.queryByText("ZHENZHEN")).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Enable ZHENZHEN for video"),
    ).not.toBeInTheDocument();
    first.unmount();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: /ZHENZHEN Active/ }),
    );
    expect(screen.getByLabelText("Enable ZHENZHEN for video")).toBeEnabled();
    expect(screen.getByLabelText("Enable ZHENZHEN for video")).toBeChecked();
  });

  it("saves all three ZHENZHEN model groups with independent enable switches and one shared key", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: /ZHENZHEN Not configured/ }),
    );
    await user.type(screen.getByLabelText("API key"), "shared-key");
    await user.click(screen.getByText("Advanced: Edit models manually"));
    const models = screen.getByLabelText("ZHENZHEN model IDs");
    await user.clear(models);
    await user.type(
      models,
      "zhenzhen/gk-4.6, zhenzhen-image-g-v2.6-flare, zhenzhen-video-gk-v15",
    );
    await user.click(screen.getByLabelText("Enable ZHENZHEN for chat"));
    await user.click(screen.getByLabelText("Enable ZHENZHEN for video"));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateProviderSettings).toHaveBeenCalledOnce());
    expect(updateProviderSettings.mock.calls[0]?.[1]).toEqual([
      expect.objectContaining({
        connectionId: "z-image",
        models: ["zhenzhen-image-g-v2.6-flare"],
        enabled: false,
        apiKey: "shared-key",
      }),
      expect.objectContaining({
        connectionId: "z-chat",
        models: ["zhenzhen/gk-4.6"],
        enabled: true,
        apiKey: "shared-key",
      }),
      expect.objectContaining({
        connectionId: "z-video",
        models: ["zhenzhen-video-gk-v15"],
        enabled: true,
        apiKey: "shared-key",
      }),
    ]);
  });

  it("separates the two built-in forms and preserves the existing ZHENZHEN models and saved key", async () => {
    const user = userEvent.setup();
    const zhenzhen = {
      providerId: "ZHENZHEN",
      connectionId: "z-image",
      protocol: "openai-image",
      baseUrl: "https://api.seedance.nz/v1",
      capabilities: ["image"],
      enabled: true,
      models: ["zhenzhen-image-g-v2.6-flare"],
      hasKey: true,
      keyPreview: "existing********key",
      isBuiltin: true,
    };
    fetchProviderSettings.mockResolvedValue({
      builtinProviderIds: ["deepseek", "ZHENZHEN"],
      providers: [
        {
          providerId: "deepseek",
          connectionId: "deepseek-official",
          protocol: "responses",
          baseUrl: "https://api.deepseek.com",
          capabilities: ["chat"],
          models: ["deepseek-flash"],
          enabled: true,
          hasKey: true,
          keyPreview: "deepseek********key",
          isBuiltin: true,
        },
        zhenzhen,
      ],
    });
    render(<ProviderSection />);
    expect(await screen.findByLabelText("DeepSeek model IDs")).toHaveValue(
      "deepseek-flash",
    );
    await user.click(screen.getByRole("button", { name: /ZHENZHEN Active/ }));
    expect(screen.getByLabelText("ZHENZHEN model IDs")).toHaveValue(
      "zhenzhen-image-g-v2.6-flare",
    );
    expect(screen.getByLabelText("API key")).toHaveAttribute(
      "placeholder",
      zhenzhen.keyPreview,
    );
    expect(screen.queryByText("z-image")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Fetch models" }));
    expect(fetchAvailableModels).toHaveBeenCalledWith(expect.any(String), {
      connectionId: "z-image",
    });
    expect(fetchModelsFromTemporaryConnection).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateProviderSettings).toHaveBeenCalledOnce());
    expect(updateProviderSettings.mock.calls[0]?.[1][0]).toMatchObject({
      connectionId: "z-image",
      models: zhenzhen.models,
      enabled: true,
    });
    expect(updateProviderSettings.mock.calls[0]?.[1][0]).not.toHaveProperty(
      "apiKey",
    );
    updateProviderSettings.mockClear();
    await user.click(
      screen.getByRole("button", { name: "Clear saved API key" }),
    );
    expect(
      screen.getByLabelText("Enable ZHENZHEN for images"),
    ).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateProviderSettings).toHaveBeenCalledOnce());
    expect(updateProviderSettings.mock.calls[0]?.[1][0]).toMatchObject({
      connectionId: "z-image",
      enabled: false,
      clearApiKey: true,
    });
    expect(deleteProviderConnection).not.toHaveBeenCalled();
  });

  it("previews ZHENZHEN with an unsaved key without persisting it", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: /ZHENZHEN Not configured/ }),
    );
    await user.type(screen.getByLabelText("API key"), "temporary-key");
    await user.click(screen.getByRole("button", { name: "Fetch models" }));
    await waitFor(() =>
      expect(fetchModelsFromTemporaryConnection).toHaveBeenCalledWith(
        expect.any(String),
        {
          providerId: "ZHENZHEN",
          protocol: "openai-image",
          baseUrl: "https://api.seedance.nz/v1",
          apiKey: "temporary-key",
        },
      ),
    );
    expect(updateProviderSettings).not.toHaveBeenCalled();
    expect(fetchAvailableModels).not.toHaveBeenCalled();
  });

  it("requires confirmation before deleting a provider connection", async () => {
    const user = userEvent.setup();
    deleteProviderConnection.mockResolvedValue({
      providers: [],
    });
    render(<ProviderSection />);
    await screen.findByRole("heading", { name: "Connections" });
    const connection = screen
      .getByRole("heading", { name: "chat-responses" })
      .closest("article");
    expect(connection).not.toBeNull();
    await user.click(
      within(connection as HTMLElement).getByRole("button", { name: "Delete" }),
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("删除供应商连接");
    expect(dialog).toHaveTextContent(
      "确定删除「chat-responses」吗？删除后该连接的本地配置将被移除。",
    );
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(deleteProviderConnection).not.toHaveBeenCalled();

    await user.click(
      within(connection as HTMLElement).getByRole("button", { name: "Delete" }),
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "删除" }),
    );
    await waitFor(() =>
      expect(deleteProviderConnection).toHaveBeenCalledWith(
        expect.any(String),
        "chat-responses",
      ),
    );
  });

  it("blocks repeated deletes while a connection is being removed and allows retry on failure", async () => {
    const user = userEvent.setup();
    let rejectDelete: (error: Error) => void = () => {};
    deleteProviderConnection.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectDelete = reject;
      }),
    );
    render(<ProviderSection />);
    const remove = (id: string) => {
      const article = screen
        .getByRole("heading", { name: id })
        .closest("article");
      if (!article) throw new Error(`Missing connection ${id}`);
      return within(article).getByRole("button", { name: "Delete" });
    };
    await screen.findByRole("heading", { name: "Connections" });
    const trigger = remove("chat-responses");
    const other = remove("image-openai");
    await user.click(trigger);
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "删除" }),
    );
    expect(trigger).toBeDisabled();
    expect(other).toBeDisabled();
    await user.dblClick(trigger);
    await user.click(other);
    expect(deleteProviderConnection).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await act(async () => rejectDelete(new Error("Delete failed")));
    expect(screen.getByText("Delete failed")).toBeVisible();
    expect(trigger).toBeEnabled();
    await user.click(trigger);
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it.each([
    {
      name: "DeepSeek",
      providerId: "deepseek",
      connectionId: "deepseek-official",
      protocol: "responses",
      baseUrl: "https://api.deepseek.com",
      capability: "chat",
      listName: "Chat Models",
      models: ["deepseek-flash", "deepseek-v4-pro"],
      extraModel: "deepseek-chat",
    },
    {
      name: "ZHENZHEN",
      providerId: "ZHENZHEN",
      connectionId: "z-image",
      protocol: "openai-image",
      baseUrl: "https://api.seedance.nz/v1",
      capability: "image",
      listName: "Image Models",
      models: ["zhenzhen-image-g-v2.6-sunburst", "zhenzhen-image-g-v2.6-flare"],
      extraModel: "zhenzhen-image-g-v2.6-lowprice",
    },
  ])(
    "lists, edits and clears $name models like custom providers",
    async (provider) => {
      const user = userEvent.setup();
      fetchProviderSettings.mockResolvedValue({
        builtinProviderIds: ["deepseek", "ZHENZHEN"],
        providers: [
          {
            providerId: provider.providerId,
            connectionId: provider.connectionId,
            protocol: provider.protocol,
            baseUrl: provider.baseUrl,
            capabilities: [provider.capability],
            models: provider.models,
            enabled: false,
            hasKey: true,
            keyPreview: "saved********key",
            isBuiltin: true,
          },
        ],
      });
      render(<ProviderSection />);
      await user.click(
        await screen.findByRole("button", {
          name: new RegExp(`^${provider.name} Inactive`),
        }),
      );

      const modelItems = () =>
        within(
          screen.getByRole("list", {
            name: provider.listName,
          }),
        )
          .getAllByRole("listitem")
          .map((item) => item.textContent);
      expect(modelItems()).toEqual(provider.models);
      expect(
        screen.getByText("Advanced: Edit models manually").closest("details"),
      ).not.toHaveAttribute("open");
      await user.click(screen.getByText("Advanced: Edit models manually"));
      const editor = screen.getByLabelText(`${provider.name} model IDs`);
      await user.clear(editor);
      await user.type(
        editor,
        `${provider.extraModel}, ${provider.models[0]}, ${provider.extraModel}`,
      );
      expect(modelItems()).toEqual([provider.extraModel, provider.models[0]]);

      await user.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() =>
        expect(updateProviderSettings).toHaveBeenCalledOnce(),
      );
      expect(updateProviderSettings.mock.calls[0]?.[1][0]).toMatchObject({
        models: [provider.extraModel, provider.models[0]],
        enabled: false,
      });
      expect(updateProviderSettings.mock.calls[0]?.[1][0]).not.toHaveProperty(
        "apiKey",
      );
      updateProviderSettings.mockClear();
      await user.click(
        screen.getByRole("button", { name: "Clear all models" }),
      );
      expect(
        screen.queryByRole("list", { name: provider.listName }),
      ).not.toBeInTheDocument();
      expect(screen.getByText(/No models configured/)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Clear all models" }),
      ).toBeDisabled();
      expect(updateProviderSettings).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() =>
        expect(updateProviderSettings).toHaveBeenCalledOnce(),
      );
      expect(updateProviderSettings.mock.calls[0]?.[1][0]).toMatchObject({
        models: [],
        enabled: false,
      });
    },
  );

  it("keeps Cancel available for an empty or invalid new provider", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Add provider" }),
    );
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toBeEnabled();
    await user.type(screen.getByLabelText("Provider ID"), "change2pro");
    expect(cancel).toBeEnabled();
    await user.click(cancel);
    expect(screen.queryByLabelText("Provider ID")).not.toBeInTheDocument();
  });

  afterEach(cleanup);

  it("groups connections by provider and shows the selected provider's connections", async () => {
    render(<ProviderSection />);

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /2 connections/i }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("2 connections")).toBeInTheDocument();
    expect(screen.getByText("chat-responses")).toBeInTheDocument();
    expect(screen.getByText("image-openai")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /add connection/i }),
    ).toBeInTheDocument();
  });

  it("keeps the official DeepSeek entry visible before it is configured", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);

    const deepseek = await screen.findByRole("button", {
      name: /DeepSeek Not configured/,
    });
    expect(deepseek).toBeInTheDocument();
    await user.click(deepseek);
    expect(
      await screen.findByText("API base URL: https://api.deepseek.com"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Chat protocol")).toHaveValue("responses");
    expect(
      screen.getByText("POST https://api.deepseek.com/responses"),
    ).toBeInTheDocument();
    await user.selectOptions(
      screen.getByLabelText("Chat protocol"),
      "chat-completions",
    );
    expect(
      screen.getByText("POST https://api.deepseek.com/chat/completions"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("GET https://api.deepseek.com/models"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("DeepSeek model IDs")).toHaveValue(
      "deepseek-flash, deepseek-v4-pro",
    );
  });

  it("shows the official entry as not configured after its key is cleared", async () => {
    fetchProviderSettings.mockResolvedValueOnce({
      builtinProviderIds: ["deepseek", "ZHENZHEN"],
      providers: [
        {
          providerId: "deepseek",
          connectionId: "deepseek-official",
          protocol: "responses",
          baseUrl: "https://api.deepseek.com",
          capabilities: ["chat"],
          models: ["deepseek-flash"],
          enabled: false,
          hasKey: false,
          keyPreview: "",
          isBuiltin: true,
        },
      ],
    });
    render(<ProviderSection />);

    expect(
      await screen.findByRole("button", { name: /DeepSeek Not configured/ }),
    ).toBeInTheDocument();
  });

  it("saves the official connection with the fixed endpoint and built-in identity", async () => {
    const user = userEvent.setup();
    const providers = [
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
        providerId: "deepseek",
        connectionId: "deepseek-official",
        protocol: "responses",
        baseUrl: "https://api.deepseek.com",
        capabilities: ["chat"],
        models: ["deepseek-flash"],
        enabled: true,
        hasKey: true,
        keyPreview: "secret-k********1234",
        isBuiltin: true,
      },
    ];
    updateProviderSettings.mockResolvedValueOnce({ providers });
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: /DeepSeek Not configured/ }),
    );
    expect(screen.getByLabelText("Enable DeepSeek for chat")).toBeChecked();
    await user.selectOptions(
      screen.getByLabelText("Chat protocol"),
      "chat-completions",
    );
    await user.type(screen.getByLabelText("API key"), "deepseek-secret");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateProviderSettings).toHaveBeenCalledOnce());
    expect(updateProviderSettings.mock.calls[0]?.[1]).toEqual([
      {
        providerId: "deepseek",
        connectionId: "deepseek-official",
        protocol: "chat-completions",
        baseUrl: "https://api.deepseek.com",
        capabilities: ["chat"],
        models: ["deepseek-flash", "deepseek-v4-pro"],
        enabled: true,
        webToolsEnabled: false,
        apiKey: "deepseek-secret",
      },
    ]);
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
    expect(
      screen.getByRole("button", { name: "Test & Fetch Models" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Test & Fetch Models" }),
    ).toHaveAttribute("title", "Please fill in Base URL and API Key");
    expect(screen.getByText(/No models configured/)).toBeInTheDocument();
    expect(
      screen.getByText("Advanced: Edit models manually").closest("details"),
    ).not.toHaveAttribute("open");
  });

  it.each([
    {
      entry: "Add provider",
      baseUrl: "https://beeapi.ai",
      prefilled: false,
    },
    {
      entry: "Add connection",
      baseUrl: "https://api.example/v1",
      prefilled: true,
    },
  ])(
    "previews models through $entry and saves the connection once",
    async ({ entry, baseUrl, prefilled }) => {
      const settings = await fetchProviderSettings();
      createProviderConnection.mockImplementationOnce(
        async (_token, input) => ({
          providers: [
            ...settings.providers,
            {
              ...settings.providers[0],
              providerId: input.providerId,
              connectionId: input.connectionId,
              displayName: "Primary relay",
              baseUrl,
              models: ["new-chat"],
            },
          ],
        }),
      );
      const user = userEvent.setup();
      render(<ProviderSection />);
      expect(
        await screen.findByRole("button", {
          name: /change2pro.*2 connections/i,
        }),
      ).toBeInTheDocument();
      await user.click(await screen.findByRole("button", { name: entry }));
      const systemId = screen.getByLabelText<HTMLInputElement>(
        "System connection ID",
      );
      const connectionId = systemId.value;
      expect(systemId).toHaveAttribute("readonly");
      expect(connectionId).toMatch(/^conn-[0-9a-f-]{36}$/);
      expect(screen.getByLabelText("Provider ID")).toHaveValue(
        prefilled ? "change2pro" : "",
      );
      if (!prefilled) {
        await user.type(screen.getByLabelText("Provider ID"), "OpenRouter");
        const urlInput = screen.getByLabelText("Base URL");
        await user.clear(urlInput);
        await user.type(urlInput, baseUrl);
      }
      expect(
        screen.queryByLabelText("Display name (optional)"),
      ).not.toBeInTheDocument();
      expect(systemId).toHaveValue(connectionId);
      const fetchButton = screen.getByRole("button", {
        name: "Test & Fetch Models",
      });
      expect(fetchButton).toBeDisabled();
      await user.type(screen.getByLabelText("API Key"), "temporary-secret");
      expect(fetchButton).toBeEnabled();
      await user.click(fetchButton);
      expect(fetchModelsFromTemporaryConnection).toHaveBeenCalledWith("local", {
        providerId: prefilled ? "change2pro" : "OpenRouter",
        protocol: "responses",
        baseUrl,
        apiKey: "temporary-secret",
      });
      const picker = await screen.findByRole("dialog");
      await user.click(
        within(picker).getByRole("checkbox", { name: "new-chat" }),
      );
      await user.click(
        within(picker).getByRole("button", { name: "Use Selected Models (1)" }),
      );
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      expect(screen.getByRole("region", { name: "Models" })).toHaveTextContent(
        "new-chat",
      );
      expect(updateProviderConnection).not.toHaveBeenCalled();
      expect(updateProviderSettings).not.toHaveBeenCalled();
      expect(createProviderConnection).not.toHaveBeenCalled();
      expect(fetchAvailableModels).not.toHaveBeenCalled();

      await user.click(fetchButton);
      const reopened = await screen.findByRole("dialog");
      expect(
        within(reopened).getByRole("checkbox", { name: /new-chat/ }),
      ).toBeChecked();
      await user.click(
        within(reopened).getByRole("button", { name: "Cancel" }),
      );
      await user.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() =>
        expect(createProviderConnection).toHaveBeenCalledOnce(),
      );
      const call = createProviderConnection.mock.calls[0];
      expect(call).toBeDefined();
      if (!call) return;
      const [, createdPayload] = call;
      expect(createdPayload).toMatchObject({
        providerId: prefilled ? "change2pro" : "OpenRouter",
        newProvider: !prefilled,
        protocol: "responses",
        baseUrl,
        apiKey: "temporary-secret",
        models: ["new-chat"],
      });
      expect(createdPayload.connectionId).toBe(connectionId);
      expect(updateProviderSettings).not.toHaveBeenCalled();
      expect(
        await screen.findByRole("button", {
          name: prefilled
            ? /change2pro.*3 connections/i
            : /OpenRouter.*1 connection/i,
        }),
      ).toBeInTheDocument();
      expect(
        await screen.findByRole("button", { name: `Edit ${connectionId}` }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", {
          name: prefilled ? /3 connections/i : /2 connections/i,
        }),
      ).toBeInTheDocument();
    },
  );

  it("preserves selected models after changing the preview key and saves the replacement key", async () => {
    createProviderConnection.mockImplementation(async () =>
      fetchProviderSettings(),
    );
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Add connection" }),
    );
    const keyInput = screen.getByLabelText("API Key");
    await user.type(keyInput, "initial-key");
    const fetchButton = screen.getByRole("button", {
      name: "Test & Fetch Models",
    });
    await user.click(fetchButton);
    const picker = await screen.findByRole("dialog");
    await user.click(
      within(picker).getByRole("checkbox", { name: "new-chat" }),
    );
    await user.click(
      within(picker).getByRole("button", { name: "Use Selected Models (1)" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    await user.clear(keyInput);
    await user.type(keyInput, "replacement-key");
    expect(screen.getByRole("region", { name: "Models" })).toHaveTextContent(
      "new-chat",
    );
    await user.click(fetchButton);
    expect(fetchModelsFromTemporaryConnection).toHaveBeenLastCalledWith(
      "local",
      {
        protocol: "responses",
        providerId: "change2pro",
        baseUrl: "https://api.example/v1",
        apiKey: "replacement-key",
      },
    );
    const reopened = await screen.findByRole("dialog");
    expect(
      within(reopened).getByRole("checkbox", { name: /new-chat/ }),
    ).toBeChecked();
    await user.click(within(reopened).getByRole("button", { name: "Cancel" }));
    expect(updateProviderSettings).not.toHaveBeenCalled();
    expect(updateProviderConnection).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(createProviderConnection).toHaveBeenCalledOnce(),
    );
    expect(createProviderConnection.mock.calls[0]?.[1]).toMatchObject({
      apiKey: "replacement-key",
      models: ["new-chat"],
    });
  });

  it("lets users correct temporary URL and key failures without creating a connection", async () => {
    fetchModelsFromTemporaryConnection
      .mockRejectedValueOnce(new Error("Invalid connection parameters."))
      .mockRejectedValueOnce(new Error("HTTP 401"));
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: /add connection/i }),
    );
    const baseUrl = screen.getByLabelText("Base URL");
    await user.clear(baseUrl);
    await user.type(baseUrl, "preview.example.test");
    await user.type(screen.getByLabelText("API Key"), "wrong-key");
    const fetchButton = screen.getByRole("button", {
      name: "Test & Fetch Models",
    });
    await user.click(fetchButton);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid connection parameters.",
    );
    await user.clear(baseUrl);
    await user.type(baseUrl, "https://preview.example.test");
    await user.click(fetchButton);
    expect(await screen.findByRole("alert")).toHaveTextContent("HTTP 401");
    const apiKey = screen.getByLabelText("API Key");
    await user.clear(apiKey);
    await user.type(apiKey, "correct-key");
    await user.click(fetchButton);
    await screen.findByRole("dialog");
    expect(fetchModelsFromTemporaryConnection).toHaveBeenLastCalledWith(
      "local",
      {
        protocol: "responses",
        providerId: "change2pro",
        baseUrl: "https://preview.example.test",
        apiKey: "correct-key",
      },
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(updateProviderSettings).not.toHaveBeenCalled();
    expect(updateProviderConnection).not.toHaveBeenCalled();
  });

  it("requires nonblank preview fields", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Add provider" }),
    );
    await user.type(screen.getByLabelText("API Key"), "   ");
    expect(
      screen.getByRole("button", { name: "Test & Fetch Models" }),
    ).toBeDisabled();
  });

  it("blocks a second submit while saving and reuses the same ID after a failed response", async () => {
    const settings = await fetchProviderSettings();
    let rejectFirst!: (error: Error) => void;
    createProviderConnection.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFirst = reject;
        }),
    );
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: /add connection/i }),
    );
    const systemId = screen.getByLabelText<HTMLInputElement>(
      "System connection ID",
    );
    const connectionId = systemId.value;
    const save = screen.getByRole("button", { name: "Save" });
    const form = save.closest("form");
    expect(form).not.toBeNull();
    if (!form) return;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(createProviderConnection).toHaveBeenCalledOnce();
    expect(save).toBeDisabled();
    await act(async () => rejectFirst(new Error("Fixture request failed")));
    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "Fixture request failed",
    );
    expect(systemId).toHaveValue(connectionId);
    const created = { ...settings.providers[0], connectionId, models: [] };
    createProviderConnection.mockResolvedValueOnce({
      providers: [...settings.providers, created],
      connection: created,
    });
    await user.click(save);
    expect(createProviderConnection).toHaveBeenCalledTimes(2);
    expect(createProviderConnection.mock.calls[1]?.[1]).toEqual(
      createProviderConnection.mock.calls[0]?.[1],
    );
    expect(createProviderConnection.mock.calls[1]?.[1]).toMatchObject({
      connectionId,
      models: [],
    });
    await user.click(
      await screen.findByRole("button", { name: `Edit ${connectionId}` }),
    );
    expect(screen.getByLabelText("System connection ID")).toHaveValue(
      connectionId,
    );
  });

  it("renames an old connection without changing its system or provider ID", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: "Edit chat-responses" }),
    );
    const systemId = screen.getByLabelText("System connection ID");
    expect(systemId).toHaveValue("chat-responses");
    expect(systemId).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Provider ID")).toHaveValue("change2pro");
    expect(screen.getByLabelText("Provider ID")).toHaveAttribute("readonly");
    expect(
      screen.queryByLabelText("Display name (optional)"),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(updateProviderSettings).toHaveBeenCalledWith("local", [
      expect.objectContaining({
        connectionId: "chat-responses",
      }),
    ]);
    expect(updateProviderSettings.mock.calls[0]?.[1][0]).not.toHaveProperty(
      "providerId",
    );
    expect(createProviderConnection).not.toHaveBeenCalled();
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
    await user.type(
      screen.getByLabelText("API Key"),
      "unsaved-replacement-key",
    );
    await user.click(screen.getByRole("button", { name: "Fetch Models" }));
    expect(fetchAvailableModels).toHaveBeenCalledWith("local", {
      connectionId: "chat-responses",
    });
    expect(fetchModelsFromTemporaryConnection).not.toHaveBeenCalled();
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
  it("searches the local video catalog without fetching upstream models", async () => {
    const user = userEvent.setup();
    render(<ProviderSection />);
    await user.click(
      await screen.findByRole("button", { name: /ZHENZHEN Not configured/ }),
    );
    await user.click(screen.getByRole("button", { name: "选择内置视频型号" }));
    await user.click(screen.getByRole("tab", { name: "Video Models (149)" }));
    await user.type(
      screen.getByRole("textbox", { name: "Search models" }),
      "Topaz",
    );
    expect(
      screen.getByRole("checkbox", { name: "Topaz-Upscale-LowPirce" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: "kling-v4-omni" }),
    ).not.toBeInTheDocument();
    expect(fetchAvailableModels).not.toHaveBeenCalled();
    expect(fetchModelsFromTemporaryConnection).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("checkbox", { name: "Topaz-Upscale-LowPirce" }),
    );
    await user.click(
      screen.getByRole("button", { name: /Use Selected Models/ }),
    );
    expect(screen.getByText("Topaz-Upscale-LowPirce")).toBeInTheDocument();
    expect(
      screen.getByText("zhenzhen-image-g-v2.6-sunburst"),
    ).toBeInTheDocument();
  });
});
