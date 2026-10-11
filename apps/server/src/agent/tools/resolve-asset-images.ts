import type { UserSupabaseClient } from "../../supabase/user.js";

/**
 * Resolve asset image references to data URIs.
 *
 * Supports multiple input formats:
 * 1. assetId in attachmentMap (current request attachments) - highest priority
 * 2. HTTP/HTTPS/data URIs - pass through
 * 3. UUID-format assetIds (from conversation history) - query database and download
 *
 * @param assetIds - Array of asset references (assetIds, URLs, or data URIs)
 * @param attachmentMap - Map of assetId → data URI for current request attachments
 * @param supabaseClient - Supabase client for querying database (required for UUID resolution)
 * @returns Object with resolved data URIs and any errors encountered
 */
export async function resolveAssetImages(
  assetIds: string[],
  attachmentMap: Record<string, string> | undefined,
  supabaseClient: UserSupabaseClient | undefined,
): Promise<{
  resolved: string[];
  errors: Array<{ assetId: string; error: string }>;
}> {
  const resolved: string[] = [];
  const errors: Array<{ assetId: string; error: string }> = [];

  // UUID regex for detecting assetIds from conversation history
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  for (const ref of assetIds) {
    // 1. Try attachmentMap first (current request attachments - highest priority)
    if (attachmentMap && attachmentMap[ref]) {
      resolved.push(attachmentMap[ref]);
      console.log(
        `[resolve-asset-images] Resolved ${ref.slice(0, 8)} from attachmentMap`,
      );
      continue;
    }

    // 2. If already a URL or data URI, use directly
    if (
      ref.startsWith("http://") ||
      ref.startsWith("https://") ||
      ref.startsWith("data:")
    ) {
      resolved.push(ref);
      console.log(
        `[resolve-asset-images] Using URL directly: ${ref.substring(0, 50)}...`,
      );
      continue;
    }

    // 3. Check if UUID format (assetId from conversation history)
    if (uuidRegex.test(ref)) {
      if (!supabaseClient) {
        errors.push({
          assetId: ref,
          error:
            "Cannot resolve assetId from conversation history: Supabase client not available",
        });
        console.warn(
          `[resolve-asset-images] Missing Supabase client for assetId ${ref.slice(0, 8)}`,
        );
        continue;
      }

      try {
        console.log(
          `[resolve-asset-images] Querying database for assetId ${ref.slice(0, 8)}...`,
        );

        // Query asset_objects table for object_path
        const { data: asset, error: dbError } = await supabaseClient
          .from("asset_objects")
          .select("bucket, object_path, mime_type")
          .eq("id", ref)
          .single();

        if (dbError || !asset) {
          errors.push({
            assetId: ref,
            error: `Asset not found in database: ${dbError?.message ?? "no data returned"}`,
          });
          console.warn(
            `[resolve-asset-images] Asset ${ref.slice(0, 8)} not found: ${dbError?.message}`,
          );
          continue;
        }

        console.log(
          `[resolve-asset-images] Downloading from storage: ${asset.bucket}/${asset.object_path.substring(0, 50)}...`,
        );

        // Download from Supabase Storage
        const { data: blob, error: storageError } =
          await supabaseClient.storage
            .from(asset.bucket)
            .download(asset.object_path);

        if (storageError || !blob) {
          errors.push({
            assetId: ref,
            error: `Storage download failed: ${storageError?.message ?? "no blob returned"}`,
          });
          console.warn(
            `[resolve-asset-images] Download failed for ${ref.slice(0, 8)}: ${storageError?.message}`,
          );
          continue;
        }

        // Convert to base64 data URI
        const arrayBuffer = await blob.arrayBuffer();
        const base64 = Buffer.from(arrayBuffer).toString("base64");
        const dataUri = `data:${asset.mime_type ?? "image/png"};base64,${base64}`;

        resolved.push(dataUri);
        console.log(
          `[resolve-asset-images] Successfully resolved assetId ${ref.slice(0, 8)} from database (${Math.round(base64.length / 1024)}KB)`,
        );
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        errors.push({ assetId: ref, error: errorMsg });
        console.error(
          `[resolve-asset-images] Exception resolving ${ref.slice(0, 8)}:`,
          err,
        );
      }
    } else {
      // Invalid format - not a URL, data URI, or valid UUID
      errors.push({
        assetId: ref,
        error:
          "Invalid format: must be a URL, data URI, or valid assetId (UUID)",
      });
      console.warn(
        `[resolve-asset-images] Invalid reference format: ${ref.substring(0, 50)}`,
      );
    }
  }

  return { resolved, errors };
}
