// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createBrandKit,
  createBrandKitAsset,
  deleteBrandKit,
  deleteBrandKitAsset,
  duplicateBrandKit,
  fetchBrandKit,
  fetchBrandKits,
  updateBrandKit,
  updateBrandKitAsset,
  uploadBrandKitAsset,
} from "../src/lib/brand-kit-api";
import {
  adminSetPlan,
  claimDailyCredits,
  fetchCreditTransactions,
  fetchCredits,
} from "../src/lib/credits-api";
import { fetchGoogleFonts } from "../src/lib/font-api";
import {
  cancelSubscription,
  changePlan,
  createCheckout,
  getSubscription,
} from "../src/lib/payments-api";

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

  it("covers Brand Kit CRUD and upload contracts", async () => {
    await fetchBrandKits("token");
    await fetchBrandKit("token", "kit-1");
    await createBrandKit("token", { name: "Studio" });
    await updateBrandKit("token", "kit-1", { name: "Updated" });
    await duplicateBrandKit("token", "kit-1");
    await deleteBrandKit("token", "kit-1");
    await createBrandKitAsset("token", "kit-1", {
      asset_type: "color",
      display_name: "Ink",
    } as never);
    await updateBrandKitAsset("token", "kit-1", "asset-1", {
      display_name: "Paper",
    });
    await deleteBrandKitAsset("token", "kit-1", "asset-1");
    await uploadBrandKitAsset(
      "token",
      "kit-1",
      "logo",
      new File(["logo"], "logo.png", { type: "image/png" }),
    );

    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:3001/api/brand-kits/kit-1/assets/upload",
      expect.objectContaining({
        method: "POST",
        headers: { Authorization: "Bearer token" },
        body: expect.any(FormData),
      }),
    );
  });

  it("covers credit and payment requests", async () => {
    await fetchCredits("token");
    await fetchCreditTransactions("token", 50);
    await claimDailyCredits("token");
    await adminSetPlan("token", "pro");
    await createCheckout("token", "pro", "monthly");
    await getSubscription("token");
    await cancelSubscription("token");
    await changePlan("token", "starter", "yearly");

    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:3001/api/credits/transactions?limit=50",
      expect.objectContaining({ headers: { Authorization: "Bearer token" } }),
    );
    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:3001/api/payments/change-plan",
      expect.objectContaining({ method: "POST" }),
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
    await expect(fetchCredits("expired")).rejects.toMatchObject({
      name: "ApiAuthError",
    });

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({
        error: { code: "invalid_plan", message: "Plan unavailable" },
      }),
    });
    await expect(adminSetPlan("token", "pro")).rejects.toMatchObject({
      name: "ApiApplicationError",
      code: "invalid_plan",
      message: "Plan unavailable",
    });
  });
});
