import { createHash, randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import type { ServerEnv } from "../../config/env.js";
import type { LocalClient } from "../../database/user.js";
import { localAssetPath, writeLocalAsset } from "../../storage/local-assets.js";
import { readImageToolAsset } from "./image-erase.js";
import type { LayerFrameAssetIO } from "./layer-frame-composite.js";

export function layerFrameAssets(
  client: LocalClient,
  env: ServerEnv,
  scope: { workspaceId: string; userId: string },
): LayerFrameAssetIO {
  return {
    read: (id) => readImageToolAsset(client, env, id, scope),
    async write(buffer) {
      const bucket = "project-assets";
      const hash = createHash("sha256").update(buffer).digest("hex");
      // The local image reader checks ownership, so the storage key is owner-scoped.
      const objectPath = `${scope.workspaceId}/content/${scope.userId}/${hash}`;
      const staging = `${objectPath}.${randomUUID()}.tmp`;
      const stagingPath = localAssetPath(env.localStorageRoot, bucket, staging);
      try {
        await writeLocalAsset(env.localStorageRoot, bucket, staging, buffer);
        await rename(
          stagingPath,
          localAssetPath(env.localStorageRoot, bucket, objectPath),
        );
      } finally {
        await rm(stagingPath, { force: true });
      }
      const { error } = await client.from("asset_objects").upsert(
        {
          workspace_id: scope.workspaceId,
          created_by: scope.userId,
          bucket,
          object_path: objectPath,
          mime_type: "image/png",
          byte_size: buffer.length,
          sha256: hash,
          deleted_at: null,
          delete_scheduled_at: null,
          orphaned_at: null,
        },
        { onConflict: "bucket,object_path" },
      );
      if (error) throw new Error(error.message);
      const { data, error: lookupError } = await client
        .from("asset_objects")
        .select("id")
        .eq("bucket", bucket)
        .eq("object_path", objectPath)
        .single();
      if (lookupError || !data) throw new Error("无法读取图层资产记录。");
      return data.id as string;
    },
  };
}
