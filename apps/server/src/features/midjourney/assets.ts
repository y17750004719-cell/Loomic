import type { ServerEnv } from "../../config/env.js";
import type { LocalClient } from "../../database/user.js";
import { readImageToolAsset } from "../jobs/image-erase.js";
export async function midjourneyAssetData(
  client: LocalClient,
  env: ServerEnv,
  id: string,
  workspaceId: string,
  userId: string,
) {
  const buffer = await readImageToolAsset(client, env, id, {
    workspaceId,
    userId,
  });
  if (buffer.length > 10 * 1024 * 1024)
    throw new Error("Midjourney 参考图超过 10MB。");
  const { data } = await client
    .from("asset_objects")
    .select("mime_type")
    .eq("id", id)
    .single();
  return `data:${data?.mime_type};base64,${buffer.toString("base64")}`;
}
