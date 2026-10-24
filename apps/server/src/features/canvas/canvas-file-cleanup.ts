import type { AdminSupabaseClient } from "../../supabase/admin.js";
import { structuredLogger } from "../../utils/structured-logger.js";
import { removeLocalAsset } from "../uploads/upload-service.js";

export type CanvasCleanupAsset = {
  bucket: string;
  object_path: string;
  asset_id: string | null;
};

export async function cleanupOrphanedCanvasFiles(
  admin: AdminSupabaseClient,
  localStorageRoot?: string,
): Promise<{ markedForDeletion: number; deleted: number }> {
  const assets: CanvasCleanupAsset[] = [];
  let total: number | null;
  // Read all pages before deleting so removals cannot shift later results.
  do {
    const { data, error, count } = await admin
      .rpc("cleanup_orphaned_canvas_assets", {}, { count: "exact" })
      .order("object_path")
      .range(assets.length, assets.length + 999);
    if (error) throw new Error(`Canvas cleanup query failed: ${error.message}`);
    if (!data?.length) break;
    assets.push(...data);
    total = count;
  } while (total === null || assets.length < total);

  let deleted = 0;
  for (const asset of assets) {
    if (await deleteCanvasAsset(admin, asset, localStorageRoot)) deleted += 1;
  }

  return { markedForDeletion: assets.length, deleted };
}

export async function deleteCanvasAsset(
  admin: AdminSupabaseClient,
  asset: CanvasCleanupAsset,
  localStorageRoot?: string,
): Promise<boolean> {
  try {
    if (
      asset.bucket !== "project-assets" ||
      asset.object_path.includes("\\") ||
      asset.object_path
        .split("/")
        .some((part) => !part || part === "." || part === "..")
    ) {
      throw new Error("Invalid canvas asset path");
    }
    if (localStorageRoot) {
      await removeLocalAsset(localStorageRoot, asset.bucket, asset.object_path);
    } else {
      const { error } = await admin.storage
        .from(asset.bucket)
        .remove([asset.object_path]);
      if (error) throw error;
    }

    if (asset.asset_id) {
      const { error } = await admin
        .from("asset_objects")
        .delete()
        .eq("id", asset.asset_id);
      if (error) throw error;
    }
    structuredLogger.info("canvas_asset_deleted", { ...asset });
    return true;
  } catch (error) {
    structuredLogger.error("canvas_asset_cleanup_failed", { ...asset, error });
    return false;
  }
}
