// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchGoogleFonts } from "../src/lib/font-api";
import {
  createProviderConnection,
  deleteProviderConnection,
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection,
  fetchProviderSettings,
  updateProviderConnection,
  updateProviderSettings,
} from "../src/lib/provider-settings-api";

const mockFetch = vi.fn();
globalThis.fetch = mockFetch;

describe("authenticated API clients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SERVER_BASE_URL", "http://localhost:3001");
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    });
  });

  it("authenticates provider settings requests and sends updates", async () => {
    await fetchProviderSettings("token");
    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:3001/api/provider-settings",
      expect.objectContaining({ headers: { Authorization: "Bearer token" } }),
    );

    const providers = [
      {
        connectionId: "image-openai",
        baseUrl: "https://images.example.test/v1",
        apiKey: "new-secret",
      },
    ];
    await updateProviderSettings("token", providers);
    expect(mockFetch).toHaveBeenLastCalledWith(
      "http://localhost:3001/api/provider-settings",
      expect.objectContaining({
        method: "PUT",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ providers }),
      }),
    );

    await deleteProviderConnection("token", "image-backup");
    expect(mockFetch).toHaveBeenLastCalledWith(
      "http://localhost:3001/api/provider-settings/image-backup",
      expect.objectContaining({
        method: "DELETE",
        headers: { Authorization: "Bearer token" },
      }),
    );
  });

  it("sends the displayed connection ID and returns the saved connection", async () => {
    const input = {
      providerId: "PrimaryRelay",
      connectionId: "conn-55555555-5555-4555-8555-555555555555",
      protocol: "openai-image",
      baseUrl: "https://example.test/v1",
    };
    const connection = {
      ...input,
      hasKey: false,
    };
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        providers: [connection],
        builtinProviderIds: [],
        connection,
      }),
    });
    await expect(
      createProviderConnection("token", input),
    ).resolves.toMatchObject({ connection });
    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:3001/api/provider-settings/connections",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
      },
    );
  });

  it("maps fonts", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        fonts: [{ family: "Inter", category: "sans", variants: ["400"] }],
      }),
    });
    await expect(fetchGoogleFonts("Inter", "sans")).resolves.toEqual([
      { family: "Inter", category: "sans", variants: ["400"] },
    ]);
  });

  it("authenticates model discovery and sends imports only to the encoded connection path", async () => {
    await fetchAvailableModels("token");
    expect(mockFetch).toHaveBeenLastCalledWith(
      "http://localhost:3001/api/provider-settings/models",
      expect.objectContaining({ headers: { Authorization: "Bearer token" } }),
    );
    await fetchAvailableModels("token", {
      connectionId: "test/connection&other",
    });
    expect(mockFetch).toHaveBeenLastCalledWith(
      "http://localhost:3001/api/provider-settings/models?connectionId=test%2Fconnection%26other",
      expect.objectContaining({ headers: { Authorization: "Bearer token" } }),
    );
    await fetchAvailableModels("token", { connectionId: "" });
    expect(mockFetch).toHaveBeenLastCalledWith(
      "http://localhost:3001/api/provider-settings/models?connectionId=",
      expect.any(Object),
    );
    await updateProviderConnection("token", "test/connection", {
      models: ["gpt-4"],
    });
    expect(mockFetch).toHaveBeenLastCalledWith(
      "http://localhost:3001/api/provider-settings/connections/test%2Fconnection",
      expect.objectContaining({
        method: "PATCH",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ models: ["gpt-4"] }),
      }),
    );
  });

  it("surfaces discovery and import errors including structured authentication errors", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ message: "Request timed out." }),
    });
    await expect(fetchAvailableModels("token")).rejects.toThrow(
      "Request timed out.",
    );
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({
        error: { message: "Missing or invalid bearer token." },
      }),
    });
    await expect(
      updateProviderConnection("token", "chat-test", { models: ["gpt-4"] }),
    ).rejects.toThrow("Missing or invalid bearer token.");
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => {
        throw new Error("not JSON");
      },
    });
    await expect(
      updateProviderConnection("token", "chat-test", { models: ["gpt-4"] }),
    ).rejects.toThrow("Failed to save provider settings.");
  });

  it("sends temporary credentials in an authenticated POST body and surfaces preview errors", async () => {
    const params = {
      providerId: "preview",
      protocol: "responses" as const,
      baseUrl: "https://preview.example.test",
      apiKey: "temporary-secret",
    };
    await fetchModelsFromTemporaryConnection("token", params);
    expect(mockFetch).toHaveBeenLastCalledWith(
      "http://localhost:3001/api/provider-settings/models/preview",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(params),
      },
    );
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ message: "HTTP 401" }),
    });
    await expect(
      fetchModelsFromTemporaryConnection("token", params),
    ).rejects.toThrow("HTTP 401");
  });
});
