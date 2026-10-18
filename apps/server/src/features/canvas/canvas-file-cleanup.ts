import type { AdminSupabaseClient } from "../../supabase/admin.js";

type OrphanedAsset = {
  bucket: string;
  object_path: string;
  asset_id: string;
};

export async function cleanupOrphanedCanvasFiles(
  admin: AdminSupabaseClient,
): Promise<{ markedForDeletion: number; deleted: number }> {
  const { data, error } = await admin.rpc("cleanup_orphaned_canvas_assets");
  if (error) throw new Error(`Canvas cleanup query failed: ${error.message}`);

  const assets = (Array.isArray(data) ? data : []) as OrphanedAsset[];
  let deleted = 0;
  for (const asset of assets) {
    const { error: storageError } = await admin.storage
      .from(asset.bucket)
      .remove([asset.object_path]);
    if (storageError) continue;

    const { error: deleteError } = await admin
      .from("asset_objects")
      .delete()
      .eq("id", asset.asset_id);
    if (!deleteError) deleted += 1;
  }

  return { markedForDeletion: assets.length, deleted };
}
