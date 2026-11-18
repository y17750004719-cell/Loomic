import { z } from "zod";
import type { ZhenzhenVideoParams } from "./video-adapter.js";
import type { ZhenzhenVideoModel } from "./video-models.js";

const mediaUrl = z
  .string()
  .refine(
    (value) =>
      /^https?:\/\//i.test(value) || /^data:(image|video|audio)\//.test(value),
    "Use a public HTTP(S) URL or media data URL.",
  );
const mediaItem = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string().min(1) }),
  z.object({
    type: z.literal("image_url"),
    image_url: z.object({ url: mediaUrl }).strict(),
    role: z.string().optional(),
  }),
  z.object({
    type: z.literal("video_url"),
    video_url: z.object({ url: mediaUrl }).strict(),
    role: z.string().optional(),
    start_time_seconds: z.number().nonnegative().optional(),
  }),
  z.object({
    type: z.literal("audio_url"),
    audio_url: z.object({ url: mediaUrl }).strict(),
    role: z.string().optional(),
  }),
]);
const nativeSchema = z
  .object({
    metadata: z.record(z.string(), z.unknown()).optional(),
    content: z.array(mediaItem).max(50).optional(),
    motion: z.record(z.string(), z.unknown()).optional(),
    image_urls: z.array(mediaUrl).optional(),
    video_urls: z.array(mediaUrl).optional(),
    audio_url: mediaUrl.optional(),
    audio_control: z
      .object({
        mode: z
          .enum(["lock_source", "remix_source", "reference_only", "native"])
          .optional(),
        denoise_strength: z.number().min(0).max(1).optional(),
        add_drive_as_reference: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type NativeVideoOptions = z.infer<typeof nativeSchema>;
export function readNativeVideoOptions(
  params: ZhenzhenVideoParams,
): NativeVideoOptions {
  if (
    Object.keys(params.providerOptions ?? {}).some((key) => key !== "zhenzhen")
  )
    throw new Error("ZHENZHEN requires providerOptions.zhenzhen.");
  return nativeSchema.parse(params.providerOptions?.zhenzhen ?? {});
}
function strings(value: unknown): string[] {
  if (value === undefined) return [];
  return z
    .union([mediaUrl, z.array(mediaUrl)])
    .transform((value) => (typeof value === "string" ? [value] : value))
    .parse(value);
}
const nonempty = (value: unknown) =>
  typeof value === "string" && value.trim().length > 0;
const int = (value: unknown, min: number, max: number) =>
  z.number().int().min(min).max(max).parse(value);
export function buildVideoRequest(
  profile: ZhenzhenVideoModel,
  params: ZhenzhenVideoParams,
): Record<string, unknown> {
  const rules = profile.rules;
  if (!rules) throw new Error("Missing video protocol rules.");
  const native = readNativeVideoOptions(params);
  const metadata = { ...native.metadata };
  if (native.content !== undefined && metadata.content !== undefined)
    throw new Error("Use one content field.");
  if (params.resolution !== undefined && metadata.resolution !== undefined)
    throw new Error("Use one resolution field.");
  if (params.aspectRatio !== undefined && metadata.ratio !== undefined)
    throw new Error("Use one ratio field.");
  if (params.enableAudio !== undefined && metadata.generate_audio !== undefined)
    throw new Error("Use one audio-generation field.");
  if (params.enableAudio !== undefined && !profile.capabilities.audio)
    throw new Error("This model does not accept enableAudio.");
  const allowed = new Set([
    ...rules.metadataFields,
    ...(rules.operation === "generate" ||
    profile.limits.allowedResolutions.length
      ? ["resolution"]
      : []),
    ...(profile.limits.allowedAspectRatios.length ? ["ratio"] : []),
    ...(rules.maxVideos ? ["video_url"] : []),
    ...(rules.maxAudios ? ["audio_url", "audio_urls"] : []),
  ]);
  for (const key of Object.keys(metadata))
    if (!allowed.has(key))
      throw new Error(`${profile.model} does not support metadata.${key}.`);
  const images = z
    .array(mediaUrl)
    .parse(params.inputImages ?? native.image_urls ?? []);
  if (params.inputImages?.length && native.image_urls)
    throw new Error("Use inputImages or image_urls, not both.");
  if (metadata.video_url !== undefined && native.video_urls)
    throw new Error("Use one reference-video field.");
  if (
    [metadata.audio_urls, metadata.audio_url, native.audio_url].filter(
      (v) => v !== undefined,
    ).length > 1
  )
    throw new Error("Use one reference-audio field.");
  const videos = strings(
    metadata.video_url ?? native.video_urls ?? params.inputVideo,
  );
  if (
    params.inputVideo &&
    (metadata.video_url !== undefined || native.video_urls)
  )
    throw new Error("Provide reference video in one field only.");
  const audios = strings(
    metadata.audio_urls ?? metadata.audio_url ?? native.audio_url,
  );
  const content =
    native.content ??
    (metadata.content === undefined
      ? []
      : z.array(mediaItem).max(50).parse(metadata.content));
  if (content.length && (images.length || videos.length || audios.length))
    throw new Error(
      "content owns all reference media; do not mix it with other reference fields.",
    );
  const count = (kind: string) =>
    content.filter((item) => item.type === `${kind}_url`).length;
  const imageCount = images.length + count("image");
  const videoCount = videos.length + count("video");
  const audioCount = audios.length + count("audio");
  if (
    imageCount < rules.minImages ||
    imageCount > profile.limits.maxInputImages
  )
    throw new Error(
      `${profile.model} requires ${rules.minImages}–${profile.limits.maxInputImages} images.`,
    );
  if (videoCount > rules.maxVideos || (rules.videoRequired && videoCount !== 1))
    throw new Error(
      `${profile.model} ${rules.videoRequired ? "requires one video" : `accepts at most ${rules.maxVideos} videos`}.`,
    );
  if (audioCount > rules.maxAudios)
    throw new Error(
      `${profile.model} accepts at most ${rules.maxAudios} audio references.`,
    );
  const prompt = params.prompt.trim();
  if (
    rules.promptRequired &&
    !prompt &&
    !(
      rules.strategy === "minimax-v2" &&
      content.some((item) => item.type === "text")
    )
  )
    throw new Error(`${profile.model} requires a prompt.`);
  let resolution = params.resolution ?? metadata.resolution;
  if (rules.strategy === "minimax-v2" && typeof resolution === "string")
    resolution = resolution.toUpperCase();
  let ratio = params.aspectRatio ?? metadata.ratio;
  if (resolution !== undefined && typeof resolution !== "string")
    throw new Error("resolution must be a string.");
  if (ratio !== undefined && typeof ratio !== "string")
    throw new Error("ratio must be a string.");
  if (
    resolution &&
    profile.limits.allowedResolutions.length &&
    !profile.limits.allowedResolutions.includes(String(resolution))
  )
    throw new Error(
      `Supported resolutions: ${profile.limits.allowedResolutions.join(", ")}.`,
    );
  if (
    ratio &&
    profile.limits.allowedAspectRatios.length &&
    !profile.limits.allowedAspectRatios.includes(String(ratio))
  )
    throw new Error(
      `Supported ratios: ${profile.limits.allowedAspectRatios.join(", ")}.`,
    );
  if (ratio && profile.limits.allowedAspectRatios.length === 0)
    throw new Error(`${profile.model} does not accept an aspect ratio.`);
  if (metadata.duration !== undefined && metadata.duration !== -1)
    throw new Error(
      "metadata.duration only supports -1 for automatic duration.",
    );
  if (metadata.duration === -1 && !rules.allowAutoDuration)
    throw new Error("Automatic duration is not supported by this model.");
  if (metadata.duration === -1 && params.duration !== undefined)
    throw new Error("Omit duration when metadata.duration=-1.");
  if (
    params.duration !== undefined &&
    profile.limits.allowedDurations.length &&
    !profile.limits.allowedDurations.includes(params.duration)
  )
    throw new Error(`Unsupported duration for ${profile.model}.`);
  if (params.duration !== undefined) int(params.duration, 1, 600);
  if (metadata.seed !== undefined) int(metadata.seed, -1, 2147483647);
  for (const key of [
    "draft",
    "generate_audio",
    "return_last_frame",
    "is_rec",
    "watermark",
    "keepOriginalSound",
    "prompt_extend",
    "prompt_optimizer",
  ])
    if (metadata[key] !== undefined) z.boolean().parse(metadata[key]);
  const body: Record<string, unknown> = { model: profile.model };
  if (prompt) body.prompt = prompt;
  if (images.length) body.images = images;
  if (videos.length) metadata.video_url = videos;
  if (audios.length) metadata.audio_url = audios;
  if (resolution) metadata.resolution = resolution;
  if (ratio) metadata.ratio = ratio;
  if (params.duration !== undefined) body.seconds = String(params.duration);
  if (params.enableAudio !== undefined && profile.capabilities.audio)
    metadata.generate_audio = params.enableAudio;
  if (
    content.length &&
    !["seedance", "upscaler", "minimax-v2"].includes(rules.strategy)
  )
    throw new Error("This model does not accept content.");
  if (native.motion)
    throw new Error("motion options are only accepted by Motion Video.");
  if (native.audio_control && rules.strategy !== "minimax-v2")
    throw new Error("audio_control is only accepted by MiniMax V2.");
  if (rules.operation !== "generate") {
    if (
      params.duration !== undefined ||
      prompt ||
      imageCount ||
      params.aspectRatio
    )
      throw new Error(
        "Upscale/finalize requests do not accept prompt, images, duration or ratio.",
      );
    if (rules.operation === "finalize") {
      const key = rules.strategy === "flux" ? "draft_cache" : "draft_task_id";
      if (!nonempty(metadata[key]))
        throw new Error(
          `metadata.${key} is required; use a completed draft from the same account and region.`,
        );
      if (videoCount || audioCount || params.resolution)
        throw new Error("Finalization inherits draft inputs and output size.");
    }
  }
  switch (rules.strategy) {
    case "seedance": {
      if (prompt.length > 20480)
        throw new Error("Seedance prompt exceeds 20480 characters.");
      if (content.some((item) => item.type === "text" || "role" in item))
        throw new Error(
          "Seedance content accepts media URLs without roles; use prompt for text.",
        );
      if (
        profile.model.endsWith("multi") &&
        !imageCount &&
        !videoCount &&
        !audioCount
      )
        throw new Error("Seedance multi requires at least one reference.");
      if (profile.model.endsWith("multi")) {
        metadata.content = content.length
          ? content
          : [
              ...images.map((url) => ({
                type: "image_url" as const,
                image_url: { url },
              })),
              ...videos.map((url) => ({
                type: "video_url" as const,
                video_url: { url },
              })),
              ...audios.map((url) => ({
                type: "audio_url" as const,
                audio_url: { url },
              })),
            ];
        Reflect.deleteProperty(body, "images");
        Reflect.deleteProperty(metadata, "video_url");
        Reflect.deleteProperty(metadata, "audio_url");
      } else if (content.length && rules.operation === "generate")
        throw new Error("Only Seedance multi accepts content.");
      if (metadata.draft !== undefined) {
        if (
          !profile.model.startsWith("seedance-2.5-") ||
          profile.model.includes("flash") ||
          rules.operation !== "generate"
        )
          throw new Error(
            "Draft mode requires Seedance 2.5 Standard generation.",
          );
        if (metadata.draft === true) metadata.resolution = "480p";
      }
      if (metadata.omni_reference_task_type !== undefined) {
        z.enum(["reference", "edit", "extend", "auto"]).parse(
          metadata.omni_reference_task_type,
        );
        if (
          !profile.model.startsWith("seedance-2.5-") ||
          !profile.model.endsWith("multi")
        )
          throw new Error(
            "omni_reference_task_type requires Seedance 2.5 multi.",
          );
        if (
          ["edit", "extend"].includes(
            String(metadata.omni_reference_task_type),
          ) &&
          !videoCount
        )
          throw new Error("Video editing/extension requires reference video.");
        if (
          metadata.omni_reference_task_type === "edit" &&
          (metadata.ratio !== "adaptive" || metadata.duration !== -1)
        )
          throw new Error(
            "Seedance edit requires ratio=adaptive and duration=-1.",
          );
      }
      if (metadata.output_format !== undefined)
        z.enum(["mp4", "mov"]).parse(metadata.output_format);
      break;
    }
    case "upscaler":
      metadata.content = [
        {
          type: "video_url" as const,
          video_url: videos[0]
            ? { url: videos[0] }
            : (content[0] as Record<string, unknown>)?.video_url,
        },
      ];
      break;
    case "topaz":
      if (metadata.quality !== undefined)
        z.enum(["Ultra", "Max", "High", "Medium", "Low"]).parse(
          metadata.quality,
        );
      break;
    case "minimax-v2": {
      if (content.some((item) => item.type === "text") && prompt)
        throw new Error("Use prompt or content text, not both.");
      const rawItems: z.infer<typeof mediaItem>[] = content.length
        ? content
        : [
            { type: "text", text: prompt },
            ...images.map((url) => ({
              type: "image_url" as const,
              image_url: { url },
              role: "reference_image",
            })),
            ...videos.map((url) => ({
              type: "video_url" as const,
              video_url: { url },
              role: "reference_video",
            })),
            ...audios.map((url) => ({
              type: "audio_url" as const,
              audio_url: { url },
              role: "reference_audio",
            })),
          ];
      if (content.length && prompt)
        rawItems.unshift({ type: "text", text: prompt });
      const items = rawItems.map((item) =>
        item.type === "text"
          ? item
          : {
              ...item,
              role:
                typeof item.role === "string"
                  ? item.role
                  : item.type === "image_url"
                    ? "first_frame"
                    : item.type === "audio_url"
                      ? "reference_audio"
                      : "reference_video",
            },
      );
      const text = items
        .filter((item) => item.type === "text")
        .map((item) => ("text" in item ? item.text : ""))
        .join("");
      if (!text.trim() || text.length > 10000)
        throw new Error("MiniMax V2 requires 1–10000 characters of text.");
      for (const [kind, roles] of [
        ["image", ["reference_image", "first_frame", "last_frame"]],
        ["video", ["reference_video"]],
        ["audio", ["reference_audio", "drive_audio"]],
      ] as const) {
        for (const item of items.filter(
          (item) => item.type === `${kind}_url`,
        )) {
          const role = "role" in item ? item.role : undefined;
          if (
            role !== undefined &&
            (typeof role !== "string" ||
              !(roles as readonly string[]).includes(role))
          )
            throw new Error(`Invalid ${kind} role: ${role}`);
        }
      }
      for (const role of ["first_frame", "last_frame", "drive_audio"])
        if (
          items.filter((item) => "role" in item && item.role === role).length >
          1
        )
          throw new Error(`Only one ${role} is allowed.`);
      if (
        items.filter(
          (item) => "role" in item && item.role === "reference_image",
        ).length > 9
      )
        throw new Error("At most 9 reference images.");
      if (
        items.filter(
          (item) =>
            item.type === "audio_url" &&
            (!("role" in item) || item.role !== "drive_audio"),
        ).length > 3
      )
        throw new Error("At most 3 reference audios.");
      resolution = resolution ?? "480P";
      ratio = ratio ?? "16:9";
      const drive = items.some(
        (item) => "role" in item && item.role === "drive_audio",
      );
      if (
        native.audio_control?.mode &&
        native.audio_control.mode !== "native" &&
        !drive
      )
        throw new Error("This audio_control mode requires drive_audio.");
      if (
        native.audio_control?.mode === "reference_only" &&
        native.audio_control.add_drive_as_reference === false
      )
        throw new Error("reference_only requires add_drive_as_reference=true.");
      if (
        native.audio_control?.mode === "lock_source" &&
        native.audio_control.denoise_strength !== undefined &&
        native.audio_control.denoise_strength !== 0
      )
        throw new Error("lock_source requires denoise_strength=0.");
      const keyframes = items.some(
        (item) =>
          "role" in item &&
          ["first_frame", "last_frame"].includes(String(item.role)),
      );
      if (["auto", "adaptive"].includes(String(ratio)) && !keyframes)
        throw new Error(
          "Adaptive ratio requires a first/last frame in MiniMax V2.",
        );
      const max = drive ? driveLimit(String(resolution), String(ratio)) : 15;
      const duration = int(params.duration ?? 5, 4, max);
      return {
        model: profile.model,
        content: items,
        resolution,
        duration,
        ratio,
        ...(native.audio_control
          ? { audio_control: native.audio_control }
          : {}),
      };
    }
    case "kling4": {
      const english = [...prompt].filter(
        (character) => character.charCodeAt(0) <= 127,
      ).length;
      if (english / 26000 + ([...prompt].length - english) / 11000 > 1)
        throw new Error("Kling 4 prompt exceeds its character budget.");
      if (images.length) {
        body.image_urls = images;
        Reflect.deleteProperty(body, "images");
      }
      if (videos.length) {
        body.video_urls = videos;
        Reflect.deleteProperty(metadata, "video_url");
      }
      const elements = z
        .array(z.string().min(1))
        .max(7)
        .parse(metadata.elementIds ?? []);
      z.array(z.string().min(1))
        .max(3)
        .parse(metadata.voiceIds ?? []);
      if (imageCount + videoCount + elements.length > 15)
        throw new Error("Kling 4 accepts at most 15 combined references.");
      break;
    }
    case "muse": {
      if (params.enableAudio === false)
        throw new Error("Muse Video always generates audio.");
      Reflect.deleteProperty(metadata, "generate_audio");
      Object.assign(body, {
        duration: params.duration ?? 10,
        resolution: resolution ?? "720p",
        ...(ratio ? { aspect_ratio: ratio } : {}),
      });
      Reflect.deleteProperty(body, "seconds");
      Reflect.deleteProperty(metadata, "resolution");
      Reflect.deleteProperty(metadata, "ratio");
      break;
    }
    case "motion":
      throw new Error("Use buildMotionVideoRequest for Motion Video.");
  }
  if (profile.model.startsWith("hailuo-h3-max")) {
    if (
      params.duration === undefined ||
      resolution === undefined ||
      (profile.model.endsWith("t2v") && !ratio)
    )
      throw new Error(
        "H3 Max requires duration, resolution, and a ratio for text-to-video.",
      );
  }
  if (profile.model.includes("-audio-drive-")) {
    if (audioCount !== 1)
      throw new Error("Audio-drive video requires exactly one audio source.");
  }
  if (profile.model.endsWith("10021") && audioCount && !imageCount)
    throw new Error("SelfLift audio reference requires an image.");
  if (profile.model.endsWith("wuxi") && videoCount && !imageCount)
    throw new Error("Wuxi reference video requires an image.");
  if (profile.model.endsWith("charswap") && metadata.frames !== undefined) {
    int(metadata.frames, 22, 362);
    if ((Number(metadata.frames) - 22) % 17 || params.duration !== undefined)
      throw new Error("charswap frames use 22+17n; omit duration.");
  }
  if (profile.model === "kling-lip-sync-video") {
    for (const key of ["sessionId", "faceId"])
      if (!nonempty(metadata[key]))
        throw new Error(`metadata.${key} is required.`);
    if (Boolean(metadata.audioId) === Boolean(metadata.audio_url))
      throw new Error("Supply exactly one audioId or audio_url.");
    const start = z
      .number()
      .nonnegative()
      .parse(metadata.soundStartTime ?? 0);
    const end = z.number().nonnegative().parse(metadata.soundEndTime);
    if (metadata.soundInsertTime !== undefined)
      z.number().nonnegative().parse(metadata.soundInsertTime);
    if (!Number.isFinite(end) || end <= start)
      throw new Error(
        "soundEndTime must be greater than soundStartTime (milliseconds).",
      );
    for (const key of ["soundVolume", "originalAudioVolume"])
      if (metadata[key] !== undefined)
        z.number().min(0).max(2).parse(metadata[key]);
  }
  if (profile.model.endsWith("-motion") || profile.model.endsWith("-edit")) {
    if (
      params.duration !== undefined ||
      params.resolution ||
      params.aspectRatio
    )
      throw new Error(
        "Kling motion/edit does not use generic duration, resolution or ratio.",
      );
  }
  if (Object.keys(metadata).length) body.metadata = metadata;
  return body;
}
function driveLimit(resolution: string, ratio: string) {
  const limits: Record<string, number[]> = {
    "16:9": [38, 25, 22],
    "9:16": [38, 25, 22],
    "4:3": [38, 33, 30],
    "3:4": [38, 33, 30],
    "3:2": [38, 29, 27],
    "2:3": [38, 29, 27],
    "1:1": [38, 38, 38],
    "21:9": [29, 19, 17],
  };
  return limits[ratio]?.[["480P", "768P", "1080P"].indexOf(resolution)] ?? 38;
}
export function buildMotionVideoRequest(
  profile: ZhenzhenVideoModel,
  params: ZhenzhenVideoParams,
) {
  const native = readNativeVideoOptions(params);
  if (!params.prompt.trim()) throw new Error("Motion Video requires a prompt.");
  if (
    native.metadata ||
    native.content ||
    native.image_urls ||
    native.video_urls ||
    params.inputImages?.length ||
    params.inputVideo ||
    native.audio_url ||
    native.audio_control ||
    params.enableAudio !== undefined
  )
    throw new Error("Motion Video only accepts motion assets.");
  const motion = z
    .object({
      template_id: z
        .enum([
          "hype-kinetic",
          "cyber-glitch",
          "blueprint-tech",
          "synthwave",
          "swiss-minimal",
          "code-cinema",
          "data-story",
          "chalk-hand",
          "voxel-world",
          "cinematic-trailer",
        ])
        .optional(),
      title: z.string().optional(),
      subtitle: z.string().optional(),
      keywords: z.array(z.string()).optional(),
      signature: z.string().optional(),
      language: z.string().optional(),
      music: z.string().optional(),
      assets: z
        .array(
          z
            .string()
            .url()
            .refine((value) => /^https?:\/\//.test(value)),
        )
        .max(4)
        .optional(),
      revise_from: z.string().min(1).optional(),
      revision_instruction: z.string().min(1).optional(),
    })
    .strict()
    .parse(native.motion ?? {});
  const duration = z
    .union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)])
    .parse(params.duration ?? 15);
  const resolution = z
    .enum(["720p", "1080p"])
    .parse(params.resolution ?? "720p");
  const ratio = z
    .enum(["16:9", "9:16", "1:1"])
    .parse(params.aspectRatio ?? "16:9");
  return {
    model: profile.model,
    prompt: params.prompt,
    duration,
    resolution,
    ratio,
    motion,
  };
}

/** Legacy /v1/videos payloads stay separate from newer task protocols. */
export function buildLegacyVideoRequest(
  profile: ZhenzhenVideoModel,
  params: ZhenzhenVideoParams,
): Record<string, unknown> {
  const model = profile.model;
  const native = readNativeVideoOptions(params);
  if (Object.keys(native).some((key) => key !== "metadata"))
    throw new Error("Legacy video models accept only native metadata options.");
  const metadata: Record<string, unknown> = { ...native.metadata };
  const allowed = new Set([
    "resolution",
    "ratio",
    ...(profile.capabilities.videoToVideo
      ? ["video_url", "extend_from_task_id"]
      : []),
  ]);
  for (const key of Object.keys(metadata))
    if (!allowed.has(key))
      throw new Error(`${model} does not support metadata.${key}.`);
  const images = z
    .array(mediaUrl)
    .max(profile.limits.maxInputImages)
    .parse(params.inputImages ?? []);
  if (params.inputVideo && metadata.video_url !== undefined)
    throw new Error("Use one reference-video field.");
  const videos = strings(params.inputVideo ?? metadata.video_url);
  if (videos.length > (profile.capabilities.videoToVideo ? 1 : 0))
    throw new Error(
      `${model} accepts at most ${profile.capabilities.videoToVideo ? 1 : 0} reference video.`,
    );
  if (metadata.extend_from_task_id !== undefined) {
    z.string().trim().min(1).parse(metadata.extend_from_task_id);
    if (videos.length)
      throw new Error(
        "Use a reference video or extend_from_task_id, not both.",
      );
  }
  if (!params.prompt.trim()) throw new Error(`${model} requires a prompt.`);
  if (params.enableAudio !== undefined)
    throw new Error("Legacy video models do not accept enableAudio.");
  if (params.resolution !== undefined && metadata.resolution !== undefined)
    throw new Error("Use one resolution field.");
  if (params.aspectRatio !== undefined && metadata.ratio !== undefined)
    throw new Error("Use one ratio field.");
  const resolution = z
    .string()
    .optional()
    .parse(params.resolution ?? metadata.resolution);
  const ratio = z
    .string()
    .optional()
    .parse(params.aspectRatio ?? metadata.ratio);
  if (resolution && !profile.limits.allowedResolutions.includes(resolution))
    throw new Error(`Unsupported resolution for ${model}.`);
  if (ratio && !profile.limits.allowedAspectRatios.includes(ratio))
    throw new Error(`Unsupported aspect ratio for ${model}.`);
  const lowprice = model.toLowerCase().includes("lowprice");
  const frameLowprice = lowprice && !model.includes("1.2");
  if (frameLowprice && images.length === 2)
    throw new Error(`${model} accepts 0, 1 or 3 images.`);
  if (params.duration !== undefined) {
    int(params.duration, 1, 600);
    // Legacy saved jobs may contain a duration that these automatic modes ignore.
    if (
      !profile.limits.durationMode &&
      !(videos.length && frameLowprice) &&
      !profile.limits.allowedDurations.includes(params.duration)
    )
      throw new Error(`Unsupported duration for ${model}.`);
  }
  const topLevelOptions = lowprice || model.toLowerCase() === "kling-v4-flash";
  const body: Record<string, unknown> = { model, prompt: params.prompt };
  Reflect.deleteProperty(metadata, "resolution");
  Reflect.deleteProperty(metadata, "ratio");
  if (images.length) body.images = images;
  if (videos.length) metadata.video_url = videos[0];
  if (!profile.limits.durationMode && !(videos.length && frameLowprice))
    body.seconds = String(params.duration ?? profile.limits.defaultDuration);
  const settings = topLevelOptions ? body : metadata;
  if (resolution)
    settings.resolution = model.toLowerCase().startsWith("minimax-h3-ow-")
      ? resolution === "720p"
        ? "768P"
        : resolution.toUpperCase()
      : resolution;
  if (ratio) settings[topLevelOptions ? "aspect_ratio" : "ratio"] = ratio;
  if (frameLowprice && images.length === 3) body.generation_type = "reference";
  if (model.toLowerCase() === "zhenzhen-video-v31-fast" && images.length === 3)
    metadata.type = "reference";
  if (Object.keys(metadata).length) body.metadata = metadata;
  return body;
}
