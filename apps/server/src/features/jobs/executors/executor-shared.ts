import type { LocalClient } from "../../../database/user.js";
import { invokeProvider, providerDelay } from "../../../generation/utils.js";
import { restoreJobMedia } from "../../uploads/inline-media.js";
import {
  readLocalAsset,
  writeLocalAsset,
} from "../../uploads/upload-service.js";
import type { ExecutorContext } from "../job-executor.js";
import type { remoteCancellation } from "./remote-cancellation.js";

export const PROVIDER_WAIT_MS = 30 * 60_000;

export async function pollProviderPrediction<
  T extends { status: string },
>(options: {
  deadline: number;
  query(): Promise<T>;
  signal?: AbortSignal | undefined;
  cancel?: (() => Promise<boolean>) | undefined;
  cancellation?: ReturnType<typeof remoteCancellation> | undefined;
  initial?: T | undefined;
  onQueryError?(error: unknown, retry: boolean): void;
}): Promise<T | undefined> {
  const { deadline, query, signal, cancel, cancellation, onQueryError } =
    options;
  let initial = options.initial;
  while (Date.now() < deadline) {
    if (cancel) await cancellation?.request(cancel);
    let prediction: T;
    try {
      prediction = initial ?? (await invokeProvider(signal, query));
      initial = undefined;
    } catch (error) {
      const code = (error as { code?: string })?.code;
      const retry =
        code === "provider_query_network_error" ||
        code === "provider_query_unavailable";
      onQueryError?.(error, retry);
      if (!retry) throw error;
      await providerDelay(5_000, signal);
      continue;
    }
    await cancellation?.observe(prediction.status);
    if (["succeeded", "failed", "canceled"].includes(prediction.status))
      return prediction;
    await providerDelay(5_000, signal);
  }
}

export function submissionFields(provider: string) {
  return {
    generation_started_at: new Date().toISOString(),
    vendor_name: provider,
  };
}

// Save the paid submission receipt before attempting to poll or honor cancellation.
export function predictionFields(
  id: string,
  createdAt = new Date().toISOString(),
) {
  return { vendor_prediction_id: id, vendor_prediction_created_at: createdAt };
}

export function executorHeartbeat(
  ctx: Pick<ExecutorContext, "renewVt">,
  visibilitySeconds: number,
  intervalMs = visibilitySeconds * 500,
) {
  return setInterval(() => void ctx.renewVt(visibilitySeconds), intervalMs);
}

export function restoreExecutorMedia<T>(
  ctx: Pick<ExecutorContext, "env" | "getAdminClient">,
  value: T,
): Promise<T> {
  return restoreJobMedia(value, ctx.env.localStorageRoot, (id) => {
    const row = ctx
      .getAdminClient()
      .database.sqlite.prepare("SELECT data FROM asset_objects WHERE id=?")
      .get(id) as { data: string } | undefined;
    return row ? JSON.parse(row.data) : undefined;
  });
}

export function findGeneratedAsset(admin: LocalClient, objectPath: string) {
  return admin
    .from("asset_objects")
    .select("id")
    .eq("bucket", "project-assets")
    .eq("object_path", objectPath)
    .maybeSingle();
}

export async function writeGeneratedBuffer(
  ctx: Pick<ExecutorContext, "env" | "assetStorage">,
  objectPath: string,
  buffer: Buffer,
) {
  const bucket = "project-assets";
  const root = ctx.env.localStorageRoot;
  try {
    await (ctx.assetStorage?.write(bucket, objectPath, buffer) ??
      writeLocalAsset(root, bucket, objectPath, buffer));
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code !== "EEXIST" ||
      !buffer.equals(await readLocalAsset(root, bucket, objectPath))
    )
      throw error;
  }
}
