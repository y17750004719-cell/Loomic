import type { UserSupabaseClient } from "../../supabase/user.js";

/**
 * Fetch source asset metadata and URL from the assets table.
 * Used by edit_image tool to retrieve parent image information.
 */
export async function fetchSourceAsset(
  userClient: UserSupabaseClient,
  sourceAssetId: string,
): Promise<{
  url: string;
  title?: string;
  width?: number;
  height?: number;
  mimeType?: string;
  version: number;
  parentAssetId?: string;
}> {
  const { data, error } = await userClient
    .from("assets")
    .select("url, title, width, height, mime_type, version, parent_asset_id")
    .eq("id", sourceAssetId)
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to fetch source asset ${sourceAssetId}: ${error?.message ?? "Asset not found"}`,
    );
  }

  return {
    url: data.url,
    version: data.version,
    ...(data.title !== null ? { title: data.title } : {}),
    ...(data.width !== null ? { width: data.width } : {}),
    ...(data.height !== null ? { height: data.height } : {}),
    ...(data.mime_type !== null ? { mimeType: data.mime_type } : {}),
    ...(data.parent_asset_id !== null
      ? { parentAssetId: data.parent_asset_id }
      : {}),
  };
}

/**
 * Create asset record in the database after image generation/editing.
 * Returns the created asset ID.
 */
export async function createAsset(
  userClient: UserSupabaseClient,
  params: {
    workspaceId: string;
    projectId?: string;
    parentAssetId?: string;
    version?: number;
    url: string;
    mimeType?: string;
    width?: number;
    height?: number;
    title?: string;
    prompt?: string;
    model?: string;
    canvasElementId?: string;
    createdBy?: string;
  },
): Promise<string> {
  const { data, error } = await userClient
    .from("assets")
    .insert({
      workspace_id: params.workspaceId,
      ...(params.projectId ? { project_id: params.projectId } : {}),
      ...(params.parentAssetId
        ? { parent_asset_id: params.parentAssetId }
        : {}),
      version: params.version ?? 1,
      url: params.url,
      ...(params.mimeType ? { mime_type: params.mimeType } : {}),
      ...(params.width ? { width: params.width } : {}),
      ...(params.height ? { height: params.height } : {}),
      ...(params.title ? { title: params.title } : {}),
      ...(params.prompt ? { prompt: params.prompt } : {}),
      ...(params.model ? { model: params.model } : {}),
      ...(params.canvasElementId
        ? { canvas_element_id: params.canvasElementId }
        : {}),
      ...(params.createdBy ? { created_by: params.createdBy } : {}),
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to create asset: ${error?.message ?? "Unknown error"}`,
    );
  }

  return data.id;
}
