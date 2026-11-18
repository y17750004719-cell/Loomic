import type {
  AsyncVideoPrediction,
  GeneratedVideo,
  VideoGenerateParams,
  VideoProvider,
} from "../../../generation/types.js";
import { GenerationError } from "../../../generation/utils.js";

export async function resolveAsyncVideo(
  provider: VideoProvider,
  params: VideoGenerateParams,
  job: Record<string, unknown>,
  persist: (fields: Record<string, unknown>) => Promise<void>,
): Promise<GeneratedVideo> {
  const saved = job.vendor_output as Record<string, unknown> | null;
  if (saved && typeof saved.url === "string")
    return {
      url: saved.url,
      mimeType: String(saved.mime_type ?? "video/mp4"),
      width: Number(saved.width),
      height: Number(saved.height),
      durationSeconds: Number(saved.duration_seconds),
      ...(saved.provider_metadata && typeof saved.provider_metadata === "object"
        ? {
            providerMetadata: saved.provider_metadata as Record<
              string,
              unknown
            >,
          }
        : {}),
    };
  if (!provider.createPrediction || !provider.getPrediction)
    throw new GenerationError(
      provider.name,
      "provider_recovery_unavailable",
      "Provider cannot resume video tasks.",
    );
  let id =
    typeof job.vendor_prediction_id === "string"
      ? job.vendor_prediction_id
      : undefined;
  if (!id) {
    if (job.generation_started_at || Number(job.attempt_count) > 1)
      throw new GenerationError(
        provider.name,
        "provider_recovery_unavailable",
        "视频提交已中断且没有可恢复的任务编号。为避免重复扣费，请手动重新生成。",
      );
    provider.validateParams?.(params);
    await persist({
      generation_started_at: new Date().toISOString(),
      vendor_name: provider.name,
    });
    let prediction: AsyncVideoPrediction;
    try {
      prediction = await provider.createPrediction(params);
    } catch (error) {
      throw new GenerationError(
        provider.name,
        "provider_submit_failed",
        `供应商视频任务提交失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
    id = prediction.id;
    await persist({
      vendor_prediction_id: id,
      vendor_prediction_created_at: new Date().toISOString(),
    });
  }
  const started = Date.parse(
    String(
      job.vendor_prediction_created_at ??
        job.generation_started_at ??
        new Date().toISOString(),
    ),
  );
  const deadline =
    (Number.isFinite(started) ? started : Date.now()) + 30 * 60_000;
  while (Date.now() < deadline) {
    let prediction: AsyncVideoPrediction;
    try {
      prediction = await provider.getPrediction(id);
    } catch (error) {
      if (
        ![
          "provider_query_network_error",
          "provider_query_unavailable",
        ].includes(String((error as { code?: string }).code))
      )
        throw error;
      await delay(5000);
      continue;
    }
    if (prediction.status === "failed" || prediction.status === "canceled")
      throw new GenerationError(
        provider.name,
        "provider_generation_failed",
        prediction.error ?? `Video task ${prediction.status}`,
      );
    if (prediction.status === "succeeded") {
      if (!prediction.output)
        throw new GenerationError(
          provider.name,
          "provider_result_missing",
          "供应商视频任务成功，但没有返回视频地址。",
        );
      const ratio = (params.aspectRatio ?? "16:9").split(":").map(Number);
      const resolution = params.resolution?.toLowerCase() ?? "720p";
      const shortEdge = resolution.includes("4k")
        ? 2160
        : resolution === "2k"
          ? 1440
          : resolution === "fhd"
            ? 1080
            : Number(/\d{3,4}/.exec(resolution)?.[0] ?? 720);
      const rw = ratio[0] || 16;
      const rh = ratio[1] || 9;
      const generated = {
        url: prediction.output,
        mimeType: "video/mp4",
        width:
          prediction.width ?? Math.round((shortEdge * rw) / Math.min(rw, rh)),
        height:
          prediction.height ?? Math.round((shortEdge * rh) / Math.min(rw, rh)),
        durationSeconds: prediction.durationSeconds ?? params.duration ?? 0,
        ...(prediction.providerMetadata
          ? { providerMetadata: prediction.providerMetadata }
          : {}),
      };
      await persist({
        generation_completed_at: new Date().toISOString(),
        vendor_output: {
          url: generated.url,
          mime_type: generated.mimeType,
          width: generated.width,
          height: generated.height,
          duration_seconds: generated.durationSeconds,
          ...(generated.providerMetadata
            ? { provider_metadata: generated.providerMetadata }
            : {}),
        },
      });
      return generated;
    }
    await delay(5000);
  }
  throw new GenerationError(
    provider.name,
    "provider_timeout",
    "视频任务已等待 30 分钟，供应商任务编号已保留，请稍后查询。",
  );
}

/** Read standard MP4 metadata without requiring an external ffprobe binary. */
export function readMp4Metadata(buffer: Buffer): {
  width?: number;
  height?: number;
  durationSeconds?: number;
} {
  const result: { width?: number; height?: number; durationSeconds?: number } =
    {};
  function boxes(start: number, end: number, depth = 0) {
    for (let offset = start; offset + 8 <= end; ) {
      let size = buffer.readUInt32BE(offset);
      let header = 8;
      if (size === 1 && offset + 16 <= end) {
        size = Number(buffer.readBigUInt64BE(offset + 8));
        header = 16;
      }
      if (size === 0) size = end - offset;
      if (size < header || !Number.isSafeInteger(size) || offset + size > end)
        break;
      const type = buffer.toString("ascii", offset + 4, offset + 8);
      const data = offset + header;
      if ((type === "moov" || type === "trak") && depth < 2)
        boxes(data, offset + size, depth + 1);
      if (type === "mvhd" && size >= header + 20) {
        const version = buffer[data];
        const scaleOffset = data + (version === 1 ? 20 : 12);
        if (scaleOffset + (version === 1 ? 12 : 8) <= offset + size) {
          const scale = buffer.readUInt32BE(scaleOffset);
          const duration =
            version === 1
              ? Number(buffer.readBigUInt64BE(scaleOffset + 4))
              : buffer.readUInt32BE(scaleOffset + 4);
          if (scale > 0 && duration > 0)
            result.durationSeconds = duration / scale;
        }
      }
      if (type === "tkhd" && size >= header + 84) {
        const width = buffer.readUInt32BE(offset + size - 8) / 65536;
        const height = buffer.readUInt32BE(offset + size - 4) / 65536;
        if (width > 0 && height > 0) {
          result.width = Math.round(width);
          result.height = Math.round(height);
        }
      }
      offset += size;
    }
  }
  boxes(0, buffer.length);
  return result;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
