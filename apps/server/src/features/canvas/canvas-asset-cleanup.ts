import type { AdminSupabaseClient } from "../../supabase/admin.js";
import {
  type CanvasCleanupAsset,
  deleteCanvasAsset,
} from "./canvas-file-cleanup.js";

export async function deleteUnusedAssetsForProject(
  admin: AdminSupabaseClient,
  projectId: string,
  localStorageRoot?: string,
): Promise<{ deleted: number; skipped: number; failed: number }> {
  const assets: (CanvasCleanupAsset & { referenced: boolean })[] = [];
  let total: number | null;
  // Collect every page before deleting; mutations must not shift later pages.
  do {
    const { data, error, count } = await admin
      .rpc(
        "get_project_asset_cleanup_candidates",
        { p_project_id: projectId },
        { count: "exact" },
      )
      .order("object_path")
      .range(assets.length, assets.length + 999);
    if (error)
      throw new Error(`Project asset cleanup query failed: ${error.message}`);
    if (!data?.length) break;
    assets.push(...data);
    total = count;
  } while (total === null || assets.length < total);

  const result = { deleted: 0, skipped: 0, failed: 0 };
  // shortcut: new references can race deletion; add a write barrier for atomic sharing.
  for (const asset of assets) {
    if (asset.referenced) {
      result.skipped += 1;
    } else if (await deleteCanvasAsset(admin, asset, localStorageRoot)) {
      result.deleted += 1;
    } else {
      result.failed += 1;
    }
  }
  return result;
}
