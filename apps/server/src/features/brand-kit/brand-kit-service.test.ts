import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedUser } from "../../supabase/user.js";
import { createBrandKitService } from "./brand-kit-service.js";

const user: AuthenticatedUser = {
  id: "user-1",
  email: "user@example.test",
  accessToken: "token",
  userMetadata: {},
};

describe("brand kit atomic updates", () => {
  it("updates default state through the atomic RPC before reloading the kit", async () => {
    const kitQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          id: "kit-1",
          name: "Studio",
          is_default: true,
          guidance_text: null,
          cover_url: null,
          created_at: "2026-10-18T00:00:00.000Z",
          updated_at: "2026-10-18T00:00:00.000Z",
        },
        error: null,
      }),
    };
    const assetsQuery = Promise.resolve({ data: [], error: null });
    Object.assign(assetsQuery, {
      select: vi.fn(() => assetsQuery),
      eq: vi.fn(() => assetsQuery),
      order: vi.fn(() => assetsQuery),
    });
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
    const client = {
      rpc,
      from: vi.fn((table: string) =>
        table === "brand_kits" ? kitQuery : assetsQuery,
      ),
    };
    const service = createBrandKitService({
      createUserClient: () => client as never,
    });

    await expect(
      service.updateKit(user, "kit-1", {
        name: " Studio ",
        guidance_text: "Keep it clean",
        is_default: true,
      }),
    ).resolves.toMatchObject({ id: "kit-1", is_default: true });

    expect(rpc).toHaveBeenCalledWith("update_brand_kit_atomic", {
      p_user_id: "user-1",
      p_kit_id: "kit-1",
      p_name: "Studio",
      p_guidance_text: "Keep it clean",
      p_update_guidance_text: true,
      p_is_default: true,
    });
  });

  it("maps a missing row from the atomic RPC to a 404", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "NOT_FOUND: brand kit not found" },
    });
    const service = createBrandKitService({
      createUserClient: () => ({ rpc }) as never,
    });

    await expect(
      service.updateKit(user, "missing-kit", { is_default: true }),
    ).rejects.toMatchObject({ code: "brand_kit_not_found", statusCode: 404 });
  });
});

const assetRow = {
  id: "asset-1",
  asset_type: "logo",
  display_name: "Primary",
  role: null,
  sort_order: 2,
  text_content: null,
  file_url: "user-1/kit-1/logo.png",
  metadata: { tone: "dark" },
  created_at: "2026-10-18T00:00:00.000Z",
  updated_at: "2026-10-18T00:00:00.000Z",
};

function query(result: unknown) {
  const q = Promise.resolve(result) as Promise<unknown> &
    Record<string, unknown>;
  for (const method of [
    "select",
    "eq",
    "in",
    "order",
    "limit",
    "not",
    "insert",
    "update",
    "delete",
    "maybeSingle",
    "single",
  ]) {
    q[method] = vi.fn(() => q);
  }
  return q;
}

describe("brand kit assets", () => {
  it("creates and updates assets with the next sort order", async () => {
    const kitQuery = query({ data: { id: "kit-1" }, error: null });
    const maxQuery = query({ data: { sort_order: 4 }, error: null });
    const insertQuery = query({ data: assetRow, error: null });
    const updateQuery = query({
      data: { ...assetRow, display_name: "Updated" },
      error: null,
    });
    const from = vi
      .fn()
      .mockReturnValueOnce(kitQuery)
      .mockReturnValueOnce(maxQuery)
      .mockReturnValueOnce(insertQuery)
      .mockReturnValueOnce(updateQuery);
    const client = { from };
    const service = createBrandKitService({
      createUserClient: () => client as never,
    });

    await expect(
      service.createAsset(user, "kit-1", {
        asset_type: "logo",
        display_name: "Primary",
        metadata: { tone: "dark" },
      }),
    ).resolves.toMatchObject({ id: "asset-1", sort_order: 2 });

    await expect(
      service.updateAsset(user, "kit-1", "asset-1", {
        display_name: "Updated",
      }),
    ).resolves.toMatchObject({ display_name: "Updated" });
    expect(insertQuery.insert).toHaveBeenCalledWith(
      expect.objectContaining({ sort_order: 5 }),
    );
    expect(updateQuery.update).toHaveBeenCalledWith({
      display_name: "Updated",
    });
  });

  it("uploads a sanitized path and removes the object when the row insert fails", async () => {
    const kitQuery = query({ data: { id: "kit-1" }, error: null });
    const maxQuery = query({ data: null, error: null });
    const insertQuery = query({ data: null, error: { message: "db down" } });
    const remove = vi.fn().mockResolvedValue({ error: null });
    const upload = vi.fn().mockResolvedValue({ error: null });
    const storageBucket = { upload, remove, createSignedUrl: vi.fn() };
    const client = {
      from: vi
        .fn()
        .mockReturnValueOnce(kitQuery)
        .mockReturnValueOnce(maxQuery)
        .mockReturnValueOnce(insertQuery),
      storage: { from: vi.fn(() => storageBucket) },
    };
    const service = createBrandKitService({
      createUserClient: () => client as never,
    });

    await expect(
      service.uploadAsset(
        user,
        "kit-1",
        "logo",
        "../unsafe logo.png",
        Buffer.from("image"),
        "image/png",
      ),
    ).rejects.toMatchObject({ code: "brand_kit_asset_create_failed" });
    expect(upload).toHaveBeenCalledWith(
      expect.stringMatching(/^user-1\/kit-1\/\d+-\.\._unsafe_logo.png$/),
      expect.any(Buffer),
      { contentType: "image/png", upsert: false },
    );
    expect(remove).toHaveBeenCalledWith([
      expect.stringMatching(/^user-1\/kit-1\/\d+-\.\._unsafe_logo.png$/),
    ]);
  });

  it("deletes file assets and duplicates source assets into a new kit", async () => {
    const remove = vi.fn().mockResolvedValue({ error: null });
    const copy = vi.fn().mockResolvedValue({ error: null });
    const storageBucket = {
      remove,
      copy,
      createSignedUrls: vi.fn().mockResolvedValue({ data: [] }),
    };
    const deleteAssetClient = {
      from: vi
        .fn()
        .mockReturnValueOnce(
          query({
            data: { id: "asset-1", file_url: "old/logo.png" },
            error: null,
          }),
        )
        .mockReturnValueOnce(query({ data: null, error: null })),
      storage: { from: vi.fn(() => storageBucket) },
    };
    const deleteService = createBrandKitService({
      createUserClient: () => deleteAssetClient as never,
    });
    await deleteService.deleteAsset(user, "kit-1", "asset-1");
    expect(remove).toHaveBeenCalledWith(["old/logo.png"]);

    const detailKit = {
      id: "kit-copy",
      name: "Brand Copy",
      is_default: false,
      guidance_text: null,
      cover_url: null,
      created_at: "2026-10-18T00:00:00.000Z",
      updated_at: "2026-10-18T00:00:00.000Z",
    };
    const duplicateClient = {
      from: vi
        .fn()
        .mockReturnValueOnce(
          query({
            data: { name: "Brand", guidance_text: "Guide" },
            error: null,
          }),
        )
        .mockReturnValueOnce(query({ data: { id: "kit-copy" }, error: null }))
        .mockReturnValueOnce(
          query({
            data: [{ ...assetRow, file_url: "old/logo.png" }],
            error: null,
          }),
        )
        .mockReturnValueOnce(query({ data: null, error: null }))
        .mockReturnValueOnce(query({ data: detailKit, error: null }))
        .mockReturnValueOnce(query({ data: [], error: null })),
      storage: { from: vi.fn(() => storageBucket) },
    };
    const duplicateService = createBrandKitService({
      createUserClient: () => duplicateClient as never,
    });
    await expect(
      duplicateService.duplicateKit(user, "kit-1"),
    ).resolves.toMatchObject({ id: "kit-copy" });
    expect(copy).toHaveBeenCalledWith(
      "old/logo.png",
      expect.stringMatching(/^user-1\/kit-copy\/\d+-copy.png$/),
    );
  });
});
