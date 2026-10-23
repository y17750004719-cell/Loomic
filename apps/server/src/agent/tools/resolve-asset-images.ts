import { readLocalAsset } from "../../features/uploads/upload-service.js";
import type { UserSupabaseClient } from "../../supabase/user.js";
import { structuredLogger } from "../../utils/structured-logger.js";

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
  localStorageRoot?: string,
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
    if (attachmentMap?.[ref]) {
      resolved.push(attachmentMap[ref]);
      structuredLogger.info("asset_resolution_attachment_hit", {
        assetId: ref,
      });
      continue;
    }

    // 2. If already a URL or data URI, use directly
    if (
      ref.startsWith("http://") ||
      ref.startsWith("https://") ||
      ref.startsWith("data:")
    ) {
      resolved.push(ref);
      structuredLogger.info("asset_resolution_url_passthrough", {
        referenceType: ref.startsWith("data:") ? "inline" : "remote",
      });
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
        structuredLogger.warn("asset_resolution_missing_client", {
          assetId: ref,
        });
        continue;
      }

      try {
        structuredLogger.info("asset_resolution_database_lookup", {
          assetId: ref,
        });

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
          structuredLogger.warn("asset_resolution_not_found", {
            assetId: ref,
            error: dbError?.message,
          });
          continue;
        }

        structuredLogger.info("asset_resolution_storage_download", {
          bucket: asset.bucket,
          objectPath: asset.object_path,
        });

        // Download from Supabase Storage
        let buffer: Buffer;
        if (localStorageRoot) {
          buffer = await readLocalAsset(
            localStorageRoot,
            asset.bucket,
            asset.object_path,
          );
        } else {
          const { data: blob, error: storageError } =
            await supabaseClient.storage
              .from(asset.bucket)
              .download(asset.object_path);
          if (storageError || !blob) {
            errors.push({
              assetId: ref,
              error: `Storage download failed: ${storageError?.message ?? "no blob returned"}`,
            });
            structuredLogger.warn("asset_resolution_download_failed", {
              assetId: ref,
              error: storageError?.message,
            });
            continue;
          }
          buffer = Buffer.from(await blob.arrayBuffer());
        }

        const base64 = buffer.toString("base64");
        const dataUri = `data:${asset.mime_type ?? "image/png"};base64,${base64}`;

        resolved.push(dataUri);
        structuredLogger.info("asset_resolution_database_success", {
          assetId: ref,
          sizeKb: Math.round(base64.length / 1024),
        });
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        errors.push({ assetId: ref, error: errorMsg });
        structuredLogger.error("asset_resolution_exception", {
          assetId: ref,
          error: err,
        });
      }
    } else {
      // Invalid format - not a URL, data URI, or valid UUID
      errors.push({
        assetId: ref,
        error:
          "Invalid format: must be a URL, data URI, or valid assetId (UUID)",
      });
      structuredLogger.warn("asset_resolution_invalid_reference", {
        assetId: ref,
      });
    }
  }

  return { resolved, errors };
}
