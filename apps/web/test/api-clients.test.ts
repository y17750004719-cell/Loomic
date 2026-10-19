// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchProviderBalance } from "../src/lib/credits-api";
import { fetchGoogleFonts } from "../src/lib/font-api";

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

  it("authenticates Provider balance requests", async () => {
    await fetchProviderBalance("token");
    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:3001/api/provider/balance",
      expect.objectContaining({ headers: { Authorization: "Bearer token" } }),
    );
  });

  it("maps fonts and structured API errors", async () => {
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

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({}),
    });
    await expect(fetchProviderBalance("expired")).rejects.toMatchObject({
      name: "ApiAuthError",
    });

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({
        error: { code: "provider_error", message: "Provider unavailable" },
      }),
    });
    await expect(fetchProviderBalance("token")).rejects.toMatchObject({
      name: "ApiApplicationError",
      code: "provider_error",
      message: "Provider unavailable",
    });
  });
});
