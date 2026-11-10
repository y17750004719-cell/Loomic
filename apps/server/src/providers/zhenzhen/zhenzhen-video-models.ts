import type { VideoModelInfo } from "../../generation/types.js";

export function getZhenzhenVideoModel(
  model: string,
): VideoModelInfo | undefined {
  const id = model.toLowerCase();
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
