import {
  ADDITIONAL_VIDEO_IDS,
  type VideoRules,
  getAdditionalVideoModel,
} from "./video-catalog.js";
export interface ZhenzhenVideoModel {
  id: string;
  model: string;
  displayName: string;
  description: string;
  addonId?: string;
  rules?: VideoRules;
  capabilities: {
    textToVideo: boolean;
    imageToVideo: boolean;
    videoToVideo: boolean;
    audio: boolean;
  };
  limits: {
    maxDuration: number;
    allowedDurations: number[];
    defaultDuration: number;
    durationMode?: "auto";
    allowedResolutions: string[];
    maxResolution: "480p" | "720p" | "1080p" | "2160p";
    maxInputImages: number;
    allowedAspectRatios: string[];
  };
}

export function getZhenzhenVideoModel(
  model: string,
): ZhenzhenVideoModel | undefined {
  const additional = getAdditionalVideoModel(model);
  if (additional) return additional;
  const id = model.toLowerCase();
  if (/^minimax-h3-ow-(t2v|i2v|r2v)(-fast)?$/.test(id))
    return {
      id: model,
      model,
      displayName: model,
      description: `${model}; asynchronous; text, up to 9 reference images and one reference video; 5/10/15s; 480p/720p (provider 768P)/1080p. Reference media are optional.`,
      capabilities: {
        textToVideo: true,
        imageToVideo: true,
        videoToVideo: true,
        audio: false,
      },
      limits: {
        maxDuration: 15,
        allowedDurations: [5, 10, 15],
        defaultDuration: 5,
        allowedResolutions: ["480p", "720p", "1080p"],
        maxResolution: "1080p",
        allowedAspectRatios: [
          "16:9",
          "1:1",
          "2:3",
          "3:2",
          "3:4",
          "4:3",
          "9:16",
          "21:9",
        ],
        maxInputImages: 9,
      },
    };
  const isV31 = id.startsWith("zhenzhen-video-v31-");
  const isOmni = id.startsWith("zhenzhen-video-g-omni-");
  const isLowprice = isOmni && id.endsWith("lowprice");
  const is12 = isLowprice && id.includes("1.2");
  const isGk = id === "zhenzhen-video-gk-v15";
  const isKling = id === "kling-v4-flash";
  if (
    !isGk &&
    !isKling &&
    ![
      "zhenzhen-video-v31-fast",
      "zhenzhen-video-v31-quality",
      "zhenzhen-video-v31-lite",
      "zhenzhen-video-g-omni-flash",
      "zhenzhen-video-g-omni-flash-lowprice",
      "zhenzhen-video-g-omni-1.1-flash-lowprice",
      "zhenzhen-video-g-omni-1.2-flash-lowprice",
    ].includes(id)
  )
    return undefined;
  const durations = isV31
    ? [8]
    : isLowprice && !is12
      ? [4, 6, 8, 10]
      : undefined;
  const min = isGk ? 6 : is12 || isKling ? 3 : 6;
  const max = isGk
    ? 30
    : is12
      ? 15
      : isKling
        ? 20
        : isV31
          ? 8
          : isLowprice
            ? 10
            : 6;
  const resolutions = isGk
    ? ["480p", "720p"]
    : isV31 || isLowprice
      ? [...(is12 ? ["360p"] : []), "720p", "1080p", "4k"]
      : ["720p"];
  const ratios = isGk
    ? ["16:9", "9:16", "1:1", "3:2", "2:3"]
    : isKling
      ? ["16:9", "9:16", "1:1", "21:9"]
      : ["16:9", "9:16"];
  const maxImages = isGk
    ? 7
    : isKling || is12
      ? 10
      : isV31
        ? id.endsWith("fast")
          ? 3
          : id.endsWith("quality")
            ? 2
            : 0
        : isLowprice
          ? 3
          : 16;
  const automatic = isOmni && !isLowprice;
  return {
    id: model,
    model,
    displayName: model,
    description: `${model}; asynchronous; ${automatic ? "automatic duration (omit duration)" : `duration ${durations?.join("/") ?? `${min}-${max}`}s`}; ${resolutions.join("/")}; ratios ${ratios.join("/")}; up to ${maxImages} images${isOmni || isKling ? "; reference video supported" : ""}.`,
    capabilities: {
      textToVideo: true,
      imageToVideo: maxImages > 0,
      videoToVideo: isOmni || isKling,
      audio: false,
    },
    limits: {
      maxDuration: max,
      maxResolution: resolutions.includes("4k") ? "2160p" : "720p",
      maxInputImages: maxImages,
      allowedDurations:
        durations ?? Array.from({ length: max - min + 1 }, (_, i) => min + i),
      defaultDuration: isV31 ? 8 : isKling ? 5 : 6,
      ...(automatic ? { durationMode: "auto" as const } : {}),
      allowedResolutions: resolutions,
      allowedAspectRatios: ratios,
    },
  };
}

export const ZHENZHEN_VIDEO_MODEL_IDS = [
  ...ADDITIONAL_VIDEO_IDS,
  "zhenzhen-video-gk-v15",
  "zhenzhen-video-v31-fast",
  "zhenzhen-video-v31-quality",
  "zhenzhen-video-v31-lite",
  "zhenzhen-video-g-omni-flash",
  "zhenzhen-video-g-omni-flash-lowprice",
  "zhenzhen-video-g-omni-1.1-flash-lowprice",
  "zhenzhen-video-g-omni-1.2-flash-lowprice",
  "kling-v4-flash",
  ...["t2v", "i2v", "r2v"].flatMap((mode) =>
    ["", "-fast"].map((suffix) => `minimax-h3-ow-${mode}${suffix}`),
  ),
];

// Keep input media and one-use task references outside saved provider options.
export function isReusableVideoMetadata(key: string): boolean {
  return [
    "mode",
    "fps",
    "generate_audio",
    "return_last_frame",
    "draft",
    "seed",
    "watermark",
    "prompt_extend",
    "prompt_optimizer",
    "safety_tolerance",
    "output_format",
    "frames",
  ].includes(key);
}

export function sanitizeReusableVideoMetadata(
  model: string,
  value: unknown,
): Record<string, unknown> {
  const fields = getZhenzhenVideoModel(model)?.rules?.metadataFields;
  if (!fields || !value || typeof value !== "object" || Array.isArray(value))
    return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, item]) =>
        fields.includes(key) &&
        isReusableVideoMetadata(key) &&
        ["string", "number", "boolean"].includes(typeof item),
    ),
  );
}
