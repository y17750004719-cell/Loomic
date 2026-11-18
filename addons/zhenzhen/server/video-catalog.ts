import type { ZhenzhenVideoModel } from "./video-models.js";
export const ADDITIONAL_VIDEO_IDS = [
  "seedance-2.0-standard-t2v",
  "seedance-2.0-standard-i2v",
  "seedance-2.0-standard-multi",
  "seedance-2.0-fast-t2v",
  "seedance-2.0-fast-i2v",
  "seedance-2.0-fast-multi",
  "seedance-2.0-mini-t2v",
  "seedance-2.0-mini-i2v",
  "seedance-2.0-mini-multi",
  "seedance-2.0-global-standard-t2v",
  "seedance-2.0-global-standard-i2v",
  "seedance-2.0-global-standard-multi",
  "seedance-2.0-global-fast-t2v",
  "seedance-2.0-global-fast-i2v",
  "seedance-2.0-global-fast-multi",
  "seedance-2.0-global-mini-t2v",
  "seedance-2.0-global-mini-i2v",
  "seedance-2.0-global-mini-multi",
  "seedance-2.5-standard-t2v",
  "seedance-2.5-standard-i2v",
  "seedance-2.5-standard-multi",
  "seedance-2.5-global-standard-t2v",
  "seedance-2.5-global-standard-i2v",
  "seedance-2.5-global-standard-multi",
  "seedance-2.5-standard-draft-to-video",
  "seedance-2.5-global-standard-draft-to-video",
  "seedance-2.5-flash-t2v",
  "seedance-2.5-flash-i2v",
  "seedance-2.5-flash-multi",
  "seedance-2.5-global-flash-t2v",
  "seedance-2.5-global-flash-i2v",
  "seedance-2.5-global-flash-multi",
  "wan-2.7-spicy-i2v",
  "wan-3.0-i2v",
  "wan-3.0-r2v",
  "wan-3.0-global-i2v",
  "wan-3.0-global-r2v",
  "wan-3.0-prime-i2v",
  "wan-3.0-prime-r2v",
  "wan-3.0-global-prime-i2v",
  "wan-3.0-global-prime-r2v",
  "wan-3.0-t2v",
  "wan-3.0-prime-t2v",
  "wan-3.0-global-t2v",
  "wan-3.0-global-prime-t2v",
  "zhenzhen-upscaler",
  "happyhorse-1.1-t2v",
  "happyhorse-1.1-i2v",
  "happyhorse-1.1-r2v",
  "kling-v3.0-std-t2v",
  "kling-v3.0-pro-t2v",
  "kling-v3.0-std-i2v",
  "kling-v3.0-pro-i2v",
  "kling-v3-turbo-std-t2v",
  "kling-v3-turbo-pro-t2v",
  "kling-v3-turbo-std-i2v",
  "kling-v3-turbo-pro-i2v",
  "kling-v3-4k-t2v",
  "kling-v3-4k-i2v",
  "kling-o3-std-t2v",
  "kling-o3-pro-t2v",
  "kling-o3-std-i2v",
  "kling-o3-pro-i2v",
  "kling-o3-std-r2v",
  "kling-o3-pro-r2v",
  "kling-o3-std-edit",
  "kling-o3-pro-edit",
  "kling-o3-4k-t2v",
  "kling-o3-4k-i2v",
  "kling-o3-4k-r2v",
  "kling-v3.0-std-motion",
  "kling-v3.0-pro-motion",
  "kling-v3.0-4k-motion",
  "kling-lip-sync-video",
  "hailuo-2.3-t2v-standard",
  "hailuo-2.3-t2v-pro",
  "hailuo-2.3-i2v-standard",
  "hailuo-2.3-i2v-pro",
  "hailuo-2.3-fast-i2v",
  "hailuo-2.3-fast-pro-i2v",
  "hailuo-h3-t2v",
  "hailuo-h3-i2v",
  "hailuo-h3-multi",
  "hailuo-h3-global-t2v",
  "hailuo-h3-global-i2v",
  "hailuo-h3-global-multi",
  "hailuo-h3-max-t2v",
  "hailuo-h3-max-i2v",
  "hailuo-h3-max-turbo-t2v",
  "hailuo-h3-max-turbo-i2v",
  "flux-3-video-t2v",
  "flux-3-video-i2v",
  "flux-3-video-v2v",
  "flux-3-video-draft-enhance",
  "flux-3-video-global-t2v",
  "flux-3-video-global-i2v",
  "flux-3-video-global-v2v",
  "flux-3-video-global-draft-enhance",
  "minimax-h3-ow-fl2va-audio-drive-fast",
  "minimax-h3-ow-ref2va-audio-drive-fast",
  "FlashVSR_video_upscale",
  "vosr2-video-upscale",
  "vidu-q3-pro-t2v",
  "vidu-q3-turbo-t2v",
  "vidu-q3-pro-fast-t2v",
  "vidu-q3-pro-i2v",
  "vidu-q3-turbo-i2v",
  "vidu-q3-pro-fast-i2v",
  "vidu-q3-pro-start-end",
  "vidu-q3-turbo-start-end",
  "vidu-q3-pro-fast-start-end",
  "vidu-q3-r2v",
  "vidu-q3-mix-r2v",
  "vidu-q3-ad-r2v",
  "vidu-q3-drama-r2v",
  "vidu-q3-drama-short-play",
  "vidu-q3-ad-short-play",
  "vidu-q4-preview-r2v",
  "vidu-q4-preview-i2v",
  "vidu-q4-preview-global-r2v",
  "vidu-q4-preview-global-i2v",
  "kling-v4-t2v",
  "kling-v4-i2v",
  "kling-v4-omni",
  "Topaz-Upscale-LowPirce",
  "MiniMax-H3",
  "zhenzhen-video-muse",
  "zhenzhen/motion-video",
  "zhenzhen/motion-video-pro",
  "minimax-h3-comfyui-max",
  "minimax-h3-comfyui-max-10020",
  "minimax-h3-comfyui-max-10021",
  "minimax-h3-comfyui-wuxi",
  "minimax-h3-comfyui-charswap",
] as const;
export type VideoProtocol = "openai-video" | "task-video" | "minimax-v2";
export type VideoStrategy =
  | "legacy"
  | "seedance"
  | "generic"
  | "kling4"
  | "upscaler"
  | "topaz"
  | "minimax-v2"
  | "muse"
  | "motion"
  | "flux";
export interface VideoRules {
  protocol: VideoProtocol;
  strategy: VideoStrategy;
  operation: "generate" | "upscale" | "finalize";
  promptRequired: boolean;
  minImages: number;
  maxVideos: number;
  maxAudios: number;
  videoRequired?: boolean;
  requiredFields?: string[];
  allowAutoDuration?: boolean;
  /** Provider-native metadata fields; these never inherit host capability fields. */
  metadataFields: readonly string[];
}
const ratios = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];
const range = (min: number, max: number) =>
  Array.from({ length: max - min + 1 }, (_, i) => i + min);
export function getAdditionalVideoModel(
  model: string,
): ZhenzhenVideoModel | undefined {
  if (!(ADDITIONAL_VIDEO_IDS as readonly string[]).includes(model)) return;
  const id = model.toLowerCase();
  let resolutions = ["720p", "1080p"];
  let durations = range(3, 15);
  let defaultDuration = 5;
  let maxImages = 0;
  let allowedRatios = [...ratios];
  let audio = false;
  const rules: VideoRules = {
    protocol: "task-video",
    strategy: "generic",
    operation: "generate",
    promptRequired: true,
    minImages: 0,
    maxVideos: 0,
    maxAudios: 0,
    metadataFields: [],
  };
  const i2v = id.includes("i2v");
  const multi = id.endsWith("multi");
  const reference = id.endsWith("r2v");
  const final = id.endsWith("draft-to-video") || id.endsWith("draft-enhance");
  if (i2v) {
    maxImages = 2;
    rules.minImages = 1;
    allowedRatios = [];
  }
  if (reference) {
    maxImages = 9;
    rules.minImages = 1;
  }
  if (id.startsWith("seedance-")) {
    rules.protocol = "openai-video";
    rules.strategy = "seedance";
    const v25 = id.startsWith("seedance-2.5");
    const flash = v25 && id.includes("flash");
    rules.metadataFields = final
      ? ["draft_task_id", "output_format", "return_last_frame"]
      : [
          "seed",
          "generate_audio",
          "return_last_frame",
          "duration",
          ...(multi ? ["content"] : []),
          ...(v25 && !flash ? ["draft"] : []),
          ...(v25 && multi ? ["omni_reference_task_type"] : []),
        ];
    resolutions = flash
      ? ["480p", "720p"]
      : [
          "480p",
          "720p",
          "1080p",
          "2k",
          "4k",
          ...(id.includes("standard")
            ? ["native1080p", ...(!v25 ? ["native4k"] : [])]
            : []),
        ];
    durations = range(4, v25 ? 30 : 15);
    rules.allowAutoDuration = true;
    if (i2v) {
      rules.promptRequired = false;
      allowedRatios = ["adaptive"];
    } else allowedRatios = ["adaptive", ...ratios];
    if (multi) {
      maxImages = v25 ? (flash ? 10 : 30) : 9;
      rules.maxVideos = v25 ? (flash ? 5 : 10) : 3;
      rules.maxAudios = rules.maxVideos;
    }
    audio = true;
  } else if (
    id === "zhenzhen-upscaler" ||
    id === "topaz-upscale-lowpirce" ||
    id === "flashvsr_video_upscale" ||
    id === "vosr2-video-upscale"
  ) {
    rules.operation = "upscale";
    rules.promptRequired = false;
    rules.videoRequired = true;
    rules.maxVideos = 1;
    rules.strategy =
      id === "zhenzhen-upscaler"
        ? "upscaler"
        : id === "topaz-upscale-lowpirce"
          ? "topaz"
          : "generic";
    if (rules.strategy === "upscaler") {
      rules.protocol = "openai-video";
      rules.metadataFields = ["content"];
    } else
      rules.metadataFields = [
        "video_url",
        ...(rules.strategy === "topaz" ? ["quality"] : []),
      ];
    resolutions =
      rules.strategy === "topaz"
        ? ["720p", "1080p", "2K", "4K"]
        : rules.strategy === "upscaler"
          ? ["720p", "1080p", "2k", "4k"]
          : [];
    durations = [];
    defaultDuration = 0;
    allowedRatios = [];
  } else if (id === "minimax-h3") {
    rules.protocol = "minimax-v2";
    rules.strategy = "minimax-v2";
    rules.maxVideos = 3;
    rules.maxAudios = 4;
    resolutions = ["480P", "768P", "1080P"];
    durations = range(4, 38);
    maxImages = 11;
    allowedRatios = [
      "16:9",
      "9:16",
      "1:1",
      "4:3",
      "3:4",
      "2:3",
      "3:2",
      "21:9",
      "adaptive",
      "auto",
    ];
    rules.metadataFields = [];
    audio = true;
  } else if (id.startsWith("wan-3.0")) {
    rules.metadataFields = [
      "video_url",
      "audio_url",
      "file_url",
      "link_url",
      "generate_audio",
      "seed",
      "duration",
      "thinking_mode",
    ];
    resolutions = ["480P", "720P", "1080P"];
    durations = range(2, 30);
    rules.allowAutoDuration = true;
    audio = true;
    if (reference) {
      maxImages = 10;
      rules.minImages = 0;
      rules.maxVideos = 5;
      rules.maxAudios = 5;
      allowedRatios = ["adaptive", ...ratios.filter((r) => r !== "21:9")];
    }
  } else if (id === "wan-2.7-spicy-i2v") {
    durations = range(2, 15);
    maxImages = 1;
    rules.metadataFields = ["audio_url", "negative_prompt", "prompt_extend"];
    rules.maxAudios = 1;
  } else if (id.startsWith("happyhorse-")) {
    durations = range(3, 15);
    rules.metadataFields = ["seed"];
    if (i2v) {
      maxImages = 1;
      rules.promptRequired = false;
    }
  } else if (id.startsWith("kling-v4-")) {
    rules.strategy = "kling4";
    durations = range(3, 30);
    rules.metadataFields = ["watermark", "elementIds", "voiceIds"];
    allowedRatios = i2v
      ? []
      : [
          ...(id.endsWith("omni") ? ["adaptive"] : []),
          "21:9",
          "16:9",
          "1:1",
          "9:16",
        ];
    if (id.endsWith("omni")) {
      maxImages = 10;
      rules.maxVideos = 5;
    }
  } else if (id.startsWith("kling-")) {
    rules.metadataFields = [
      "video_url",
      "characterOrientation",
      "keepOriginalSound",
      "sessionId",
      "faceId",
      "audioId",
      "audio_url",
      "soundStartTime",
      "soundEndTime",
      "soundInsertTime",
      "soundVolume",
      "originalAudioVolume",
      "elementIds",
      "voiceIds",
      "multi_prompt",
      "sound",
    ];
    // shortcut: the guide does not enumerate v3/o3 duration/resolution values; upstream validates optional native choices.
    resolutions = [];
    durations = [];
    allowedRatios = i2v ? [] : ["16:9", "9:16", "1:1"];
    if (reference) {
      maxImages = 7;
    }
    if (id.endsWith("-edit")) {
      maxImages = 4;
      rules.videoRequired = true;
      rules.maxVideos = 1;
    }
    if (id.endsWith("-motion")) {
      maxImages = 1;
      rules.minImages = 1;
      rules.videoRequired = true;
      rules.maxVideos = 1;
      rules.promptRequired = false;
      allowedRatios = [];
    }
    if (id === "kling-lip-sync-video") {
      rules.promptRequired = false;
      rules.maxAudios = 1;
      allowedRatios = [];
    }
  } else if (id.startsWith("hailuo-2.3")) {
    // shortcut: the guide omits exact 2.3 ranges; validate optional native values upstream.
    durations = [];
    resolutions = [];
    maxImages = i2v ? 1 : 0;
    rules.metadataFields = ["prompt_optimizer"];
  } else if (id.startsWith("hailuo-h3")) {
    durations = range(5, 15);
    resolutions = id.includes("max-turbo")
      ? ["480p", "768p"]
      : id.includes("max")
        ? ["480P", "768P"]
        : ["768P", "2K"];
    rules.metadataFields = ["video_url", "audio_url"];
    if (multi) {
      maxImages = 9;
      rules.maxVideos = 3;
      rules.maxAudios = 3;
      allowedRatios = ["adaptive", ...ratios];
    }
  } else if (id.startsWith("flux-3-video")) {
    rules.strategy = "flux";
    rules.metadataFields = final
      ? ["draft_cache"]
      : ["video_url", "draft", "generate_audio", "safety_tolerance"];
    resolutions = ["hd", "fhd"];
    durations = range(5, 20);
    allowedRatios = [
      "auto",
      "21:9",
      "2:1",
      "16:9",
      "4:3",
      "1:1",
      "3:4",
      "9:16",
    ];
    audio = true;
    if (i2v) maxImages = 10;
    if (id.endsWith("v2v")) {
      rules.videoRequired = true;
      rules.maxVideos = 1;
    }
  } else if (id.startsWith("minimax-h3-ow-")) {
    resolutions = ["480p", "720p"];
    durations = [];
    maxImages = 9;
    rules.maxAudios = 1;
    rules.metadataFields = ["audio_url", "video_url"];
    rules.promptRequired = false;
  } else if (id.startsWith("minimax-h3-comfyui")) {
    durations = range(
      id.endsWith("wuxi") || id.endsWith("charswap") ? 5 : 3,
      15,
    );
    maxImages = id.endsWith("10020") ? 6 : 9;
    resolutions = id.endsWith("charswap")
      ? ["480p", "768p", "1088p", "auto"]
      : id.endsWith("wuxi")
        ? ["480p", "704p", "768p", "928p", "1088p", "1440p", "2160p"]
        : id.endsWith("max")
          ? ["480p", "608p", "768p", "896p", "1088p", "1280p", "1440p"]
          : ["480p", "608p", "672p", "768p"];
    allowedRatios = id.endsWith("charswap")
      ? ["auto", ...ratios]
      : id.endsWith("wuxi")
        ? ratios
        : ["16:9", "9:16"];
    rules.metadataFields = ["audio_urls", "video_url", "seed", "frames"];
    rules.maxAudios = id.endsWith("charswap") ? 0 : 3;
    rules.maxVideos = id.endsWith("charswap") ? 1 : id.endsWith("wuxi") ? 3 : 0;
    if (id.endsWith("charswap")) {
      rules.videoRequired = true;
      rules.minImages = 1;
    }
    audio = true;
  } else if (id.startsWith("vidu-q4")) {
    resolutions = ["540p", "720p", "1080p", "2k", "4k"];
    durations = range(3, 16);
    maxImages = reference ? 15 : 1;
    rules.metadataFields = [
      "audio_urls",
      "generate_audio",
      "is_rec",
      "watermark",
    ];
    rules.maxAudios = reference ? 3 : 0;
    audio = true;
    rules.promptRequired = !i2v;
    allowedRatios = reference ? ["16:9", "9:16", "1:1", "4:3", "3:4"] : [];
  } else if (id.startsWith("vidu-q3")) {
    // shortcut: Q3 ranges are not enumerated in the guide; avoid imposing host guesses on optional fields.
    resolutions = [];
    durations = [];
    rules.metadataFields = [
      "script_name",
      "seed",
      "audio",
      "movement_amplitude",
      "style",
    ];
    if (id.includes("start-end")) {
      maxImages = 2;
      rules.minImages = 2;
      allowedRatios = [];
    }
    if (i2v) maxImages = 1;
    if (reference) {
      maxImages = 7;
    }
  } else if (id === "zhenzhen-video-muse") {
    rules.strategy = "muse";
    resolutions = ["720p"];
    durations = range(2, 10);
    defaultDuration = 10;
    maxImages = 9;
    allowedRatios = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"];
    audio = true;
  } else if (id.startsWith("zhenzhen/motion-video")) {
    rules.strategy = "motion";
    resolutions = ["720p", "1080p"];
    durations = [15, 30, 45, 60];
    defaultDuration = 15;
    allowedRatios = ["16:9", "9:16", "1:1"];
  }
  if (final) {
    rules.operation = "finalize";
    rules.promptRequired = false;
    maxImages = 0;
    rules.minImages = 0;
    rules.maxVideos = 0;
    rules.maxAudios = 0;
    durations = [];
    resolutions = [];
    allowedRatios = [];
  }
  rules.requiredFields = final
    ? [
        `metadata.${rules.strategy === "flux" ? "draft_cache" : "draft_task_id"}`,
      ]
    : id.startsWith("hailuo-h3-max")
      ? ["duration", "resolution", ...(!i2v ? ["aspectRatio"] : [])]
      : id === "kling-lip-sync-video"
        ? ["metadata.sessionId", "metadata.faceId", "metadata.soundEndTime"]
        : [];
  const maxDuration = Math.max(0, ...durations);
  return {
    id: model,
    model,
    displayName: model,
    description: `${model}; ${rules.operation}; ${rules.protocol}; ${rules.promptRequired ? "prompt required" : "prompt optional"}; images ${rules.minImages}–${maxImages}; videos ≤${rules.maxVideos}; audio references ≤${rules.maxAudios}; ${durations.length ? `duration ${durations.join("/")}s` : "native/default duration"}; ${resolutions.join("/") || "native resolution"}${final ? "; requires a completed draft ID/cache" : ""}; required fields: ${rules.requiredFields.join(", ") || "none beyond prompt/media"}; providerOptions.zhenzhen: {metadata:{${rules.metadataFields.join(", ")}}${rules.strategy === "minimax-v2" ? ",content:[{type:text,text:...}, media URL with role],audio_control:{mode,denoise_strength,add_drive_as_reference}" : rules.strategy === "motion" ? ",motion:{template_id,title,subtitle,keywords,assets,revise_from,revision_instruction}" : ""}}.`,
    addonId: "zhenzhen",
    rules,
    capabilities: {
      textToVideo:
        rules.minImages === 0 &&
        !rules.videoRequired &&
        rules.operation === "generate",
      imageToVideo: maxImages > 0,
      videoToVideo: rules.maxVideos > 0,
      audio,
    },
    limits: {
      maxDuration,
      allowedDurations: durations,
      defaultDuration,
      allowedResolutions: resolutions,
      maxResolution: resolutions.some((value) => /4k|2160|2k/i.test(value))
        ? "2160p"
        : resolutions.some((value) => /108[08]|fhd/i.test(value))
          ? "1080p"
          : resolutions.some((value) => /720|768|hd/i.test(value))
            ? "720p"
            : "480p",
      maxInputImages: maxImages,
      allowedAspectRatios: allowedRatios,
      ...(rules.operation !== "generate"
        ? { durationMode: "auto" as const }
        : {}),
    },
  };
}
