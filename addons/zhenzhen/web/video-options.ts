import type { ZhenzhenVideoParams } from "../server/video-adapter.js";
import { getZhenzhenVideoModel } from "../server/video-models.js";
import {
  buildLegacyVideoRequest,
  buildMotionVideoRequest,
  buildVideoRequest,
} from "../server/video-request.js";
export function ownsVideo(model: unknown): model is string {
  return typeof model === "string" && model.startsWith("ZHENZHEN/z-video:");
}
export function videoProfile(model: string) {
  return getZhenzhenVideoModel(model.slice(model.indexOf(":") + 1));
}
export function requiresVideoPrompt(model: string) {
  return videoProfile(model)?.rules?.promptRequired ?? true;
}
export function prepareVideoRequest(
  params: ZhenzhenVideoParams,
): ZhenzhenVideoParams {
  const profile = videoProfile(params.model);
  if (!profile)
    throw new Error("此 ZHENZHEN 视频型号尚未接入，请选择目录中支持的型号。");
  if (profile.rules)
    profile.rules.strategy === "motion"
      ? buildMotionVideoRequest(profile, params)
      : buildVideoRequest(profile, params);
  else buildLegacyVideoRequest(profile, params);
  return params;
}

/** Returns a prepared request only; the user still presses Generate to submit it. */
export function videoFollowUps(
  output: {
    videoUrl?: string;
    sourceModel?: string;
    providerOptions?: Record<string, unknown>;
    providerMetadata?: Record<string, unknown>;
  },
  availableModels: readonly string[],
) {
  const actions: Array<{ label: string; params: ZhenzhenVideoParams }> = [];
  const route = (id: string) => `ZHENZHEN/z-video:${id}`;
  const source = output.sourceModel?.split(":").slice(1).join(":") ?? "";
  const options = output.providerOptions?.zhenzhen as
    | { metadata?: Record<string, unknown> }
    | undefined;
  const metadata = output.providerMetadata;
  if (options?.metadata?.draft === true && metadata) {
    const model =
      source.startsWith("seedance-2.5-") && source.includes("standard")
        ? route(
            `seedance-2.5-${source.includes("global") ? "global-" : ""}standard-draft-to-video`,
          )
        : source.startsWith("flux-3-video")
          ? route(
              `flux-3-video-${source.includes("global") ? "global-" : ""}draft-enhance`,
            )
          : undefined;
    const key = source.startsWith("flux") ? "draft_cache" : "draft_task_id";
    const id =
      key === "draft_cache"
        ? metadata.draft_cache
        : (metadata.draft_task_id ?? metadata.taskId);
    if (model && availableModels.includes(model) && typeof id === "string")
      actions.push({
        label: "用此样片准备成片",
        params: {
          model,
          prompt: "",
          providerOptions: { zhenzhen: { metadata: { [key]: id } } },
        },
      });
  }
  if (output.videoUrl && availableModels.includes(route("zhenzhen-upscaler")))
    actions.push({
      label: "对此视频准备超分",
      params: {
        model: route("zhenzhen-upscaler"),
        prompt: "",
        providerOptions: {
          zhenzhen: {
            metadata: {
              content: [
                { type: "video_url", video_url: { url: output.videoUrl } },
              ],
            },
          },
        },
      },
    });
  return actions;
}
export function usesVideoFrames(model: string) {
  return (videoProfile(model)?.rules?.operation ?? "generate") === "generate";
}
