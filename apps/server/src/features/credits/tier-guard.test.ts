import { describe, expect, it, vi } from "vitest";

import { TierGuardError, createTierGuard } from "./tier-guard.js";

function setup(count: number | null, error: { message: string } | null = null) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue({ count, error }),
  };
  const getAdminClient = vi.fn(() => ({ from: vi.fn(() => query) }) as never);
  return { guard: createTierGuard({ getAdminClient }), query, getAdminClient };
}

describe("tier guard", () => {
  it("enforces model, image, and video plan boundaries", () => {
    const { guard } = setup(0);
    expect(() =>
      guard.checkModelAccess("free", "google-official/gemini-2.5-flash-image"),
    ).not.toThrow();
    expect(() =>
      guard.checkModelAccess("free", "black-forest-labs/flux-kontext-max"),
    ).toThrow(TierGuardError);
    expect(() => guard.checkResolution("starter", "hd")).toThrow(
      expect.objectContaining({
        code: "resolution_not_allowed",
        statusCode: 403,
      }),
    );
    expect(() => guard.checkResolution("pro", "hd")).not.toThrow();
    expect(() => guard.checkVideoResolution("pro", "4k")).toThrow(
      expect.objectContaining({
        code: "resolution_not_allowed",
        statusCode: 403,
      }),
    );
    expect(() => guard.checkVideoResolution("ultra", "4k")).not.toThrow();
  });

  it("calculates image and video costs from the shared tariff", () => {
    const { guard } = setup(0);
    expect(
      guard.calculateCreditCost(
        "google-official/gemini-2.5-flash-image",
        "image_generation",
        { quality: "hd" },
      ),
    ).toBe(10);
    expect(
      guard.calculateCreditCost("metaso/minimax-h3", "video_generation", {
        duration: 5,
        resolution: "720p",
      }),
    ).toBeGreaterThan(0);
  });

  it("blocks at the plan concurrency limit and fails open on query errors", async () => {
    const atLimit = setup(1);
    await expect(
      atLimit.guard.checkConcurrency("workspace-1", "free"),
    ).rejects.toMatchObject({
      code: "concurrency_limit",
      statusCode: 429,
    });
    expect(atLimit.query.in).toHaveBeenCalledWith("status", [
      "queued",
      "running",
    ]);

    const unavailable = setup(null, { message: "database unavailable" });
    await expect(
      unavailable.guard.checkConcurrency("workspace-1", "free"),
    ).resolves.toBeUndefined();
  });
});
