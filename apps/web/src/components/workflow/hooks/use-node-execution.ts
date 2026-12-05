import { sanitizeErrorMessage } from "@/lib/error-message";
import { supportedResolutions } from "@/lib/media-display-dimensions";
import {
  createImageGenerationJob,
  createVideoGenerationJob,
} from "@/lib/server-api";
import { getAddonNode } from "@/providers/addon-nodes";
import { getVideoAddon } from "@/providers/addons";
import { normalizeWorkflowImageSettings } from "@/providers/image-options";
import {
  IMAGE_ASPECT_RATIO_AUTO,
  UNSUPPORTED_PROVIDER_IMAGE_ASPECT_RATIO,
  imageModelSupportsAspectRatio,
  resolveImageAspectRatioSubmission,
} from "@loomic/shared";
import { useCallback, useRef } from "react";
import type { WorkflowCanvasProps } from "../types";
import { loadAssetImage } from "../utils/media";
import type { WorkflowGraph } from "./use-workflow-graph";

export function useNodeExecution(
  { accessToken, canvas, imageModels, videoModels = [] }: WorkflowCanvasProps,
  graph: WorkflowGraph,
  persistNow: () => Promise<void>,
  addonHost: unknown,
  ensureFresh?: (nodeId: string) => Promise<string>,
) {
  const { nodesRef, edgesRef, updateNodeData, resolveIncomingImages } = graph;
  const activeRunsRef = useRef(new Set<string>());
  const runNode = useCallback(
    async (nodeId: string) => {
      const node = nodesRef.current.find((item) => item.id === nodeId);
      const refreshUpstream = () =>
        Promise.all(
          edgesRef.current
            .filter(
              (edge) =>
                edge.target === nodeId &&
                nodesRef.current.some(
                  (source) =>
                    source.id === edge.source && source.type === "layer-frame",
                ),
            )
            .map((edge) => ensureFresh?.(edge.source)),
        );
      const addonNode = node?.type ? getAddonNode(node.type) : undefined;
      if (addonNode) {
        if (activeRunsRef.current.has(nodeId)) return;
        activeRunsRef.current.add(nodeId);
        try {
          await refreshUpstream();
          await addonNode.canvasExtension?.runNode?.(addonHost as never, node);
        } catch (error) {
          updateNodeData(nodeId, {
            error: sanitizeErrorMessage(error, "上游图层画板无法合成。"),
          });
        } finally {
          activeRunsRef.current.delete(nodeId);
        }
        return;
      }
      const selectedModel =
        node?.data.model ??
        (node?.type === "video-generator"
          ? videoModels[0]?.id
          : imageModels[0]?.id);
      const requiresPrompt =
        node?.type !== "video-generator" ||
        !selectedModel ||
        getVideoAddon(selectedModel)?.requiresVideoPrompt(selectedModel) !==
          false;
      if (
        !node ||
        (node.type !== "image-generator" && node.type !== "video-generator") ||
        (!node.data.prompt?.trim() && requiresPrompt) ||
        node.data.uploading ||
        node.data.status === "queued" ||
        node.data.status === "running" ||
        activeRunsRef.current.has(nodeId) ||
        node.data.jobId
      )
        return;
      const isVideo = node.type === "video-generator";
      const imageModelId = node.data.model ?? imageModels[0]?.id;
      activeRunsRef.current.add(nodeId);
      updateNodeData(nodeId, { status: "queued", error: undefined });
      try {
        const videoModel = videoModels.find(
          (item) => item.id === (node.data.model ?? videoModels[0]?.id),
        );
        const videoAddon = getVideoAddon(videoModel?.id);
        const useImages =
          !isVideo ||
          !videoAddon ||
          !videoModel ||
          videoAddon.usesVideoFrames(videoModel.id);
        if (useImages) await refreshUpstream();
        await persistNow();
        const connected = useImages ? resolveIncomingImages(nodeId) : [];
        if (
          useImages &&
          connected.length !==
            edgesRef.current.filter((edge) => edge.target === nodeId).length
        )
          throw new Error(
            "有上游节点尚未提供图片，请先上传素材或运行上游节点。",
          );
        const references = [
          ...(useImages && isVideo && node.data.firstFrameAssetId
            ? [
                {
                  assetId: node.data.firstFrameAssetId,

                  label: "首帧",
                },
              ]
            : []),
          ...connected,
          ...(useImages && isVideo && node.data.lastFrameAssetId
            ? [
                {
                  assetId: node.data.lastFrameAssetId,

                  label: "尾帧",
                },
              ]
            : []),
        ];
        if (isVideo && !videoModel)
          throw new Error("尚未配置可用的视频模型，请先配置视频 Provider。");
        if (
          useImages &&
          isVideo &&
          node.data.lastFrameAssetId &&
          references.length < 2
        )
          throw new Error("请先设置首帧，再设置尾帧。");
        const imageModel = imageModels.find(
          (item) => item.id === (node.data.model ?? imageModels[0]?.id),
        );
        const limit = isVideo
          ? (videoModel?.limits?.maxInputImages ?? 2)
          : (imageModel?.imageCapabilities?.maxInputImages ?? 14);
        if (references.length > limit)
          throw new Error(`当前模型最多支持 ${limit} 张参考图片。`);
        if (
          isVideo &&
          references.length &&
          !videoAddon &&
          videoModel?.capabilities?.imageToVideo === false
        )
          throw new Error("当前模型不支持图片输入，请选择图生视频模型。");
        if (
          isVideo &&
          !videoAddon &&
          !references.length &&
          videoModel?.capabilities?.textToVideo === false
        )
          throw new Error("当前模型需要参考图片。");
        const inputImages: string[] = [];
        let totalLength = 0;
        for (const image of useImages ? references : []) {
          const imageData = await loadAssetImage(accessToken, image.assetId);
          totalLength += imageData.length;
          if (totalLength > 24 * 1024 * 1024)
            throw new Error("参考图片总大小不能超过 18 MB。");
          inputImages.push(imageData);
        }
        const common = {
          project_id: canvas.projectId,
          canvas_id: canvas.id,
          prompt: node.data.prompt?.trim() ?? "",
          ...(inputImages.length ? { input_images: inputImages } : {}),
          node_id: nodeId,
          idempotency_key: crypto.randomUUID(),
        };
        const addonParams =
          videoAddon && videoModel
            ? videoAddon.prepareVideoRequest({
                model: videoModel.id,
                prompt: node.data.prompt?.trim() ?? "",
                ...(inputImages.length ? { inputImages } : {}),
                ...(node.data.duration !== undefined
                  ? { duration: node.data.duration }
                  : {}),
                ...(node.data.resolution
                  ? { resolution: node.data.resolution }
                  : {}),
                ...(node.data.aspectRatio
                  ? { aspectRatio: node.data.aspectRatio }
                  : {}),
                ...(node.data.providerOptions
                  ? { providerOptions: node.data.providerOptions }
                  : {}),
                ...(node.data.enableAudio !== undefined
                  ? { enableAudio: node.data.enableAudio }
                  : {}),
              })
            : undefined;
        const imageSettings = isVideo
          ? {}
          : normalizeWorkflowImageSettings(
              imageModelId ?? "",
              imageModel,
              node.data,
              references.length ? "image-to-image" : "text-to-image",
            );
        const providerFraming =
          imageSettings.aspectRatio === IMAGE_ASPECT_RATIO_AUTO;
        if (
          providerFraming &&
          !imageModel?.imageCapabilities?.providerAspectRatio
        )
          throw new Error(UNSUPPORTED_PROVIDER_IMAGE_ASPECT_RATIO);
        const aspectRatio = resolveImageAspectRatioSubmission({
          selected: imageSettings.aspectRatio,
          supportsAspectRatio: imageModelSupportsAspectRatio(
            imageModel?.imageCapabilities,
          ),
        });
        const { job } = isVideo
          ? await createVideoGenerationJob(accessToken, {
              ...common,
              model: videoModel?.id,
              ...(addonParams
                ? {
                    ...(addonParams.aspectRatio
                      ? { aspect_ratio: addonParams.aspectRatio }
                      : {}),
                    ...(addonParams.resolution
                      ? { resolution: addonParams.resolution }
                      : {}),
                    ...(addonParams.duration !== undefined
                      ? { duration: addonParams.duration }
                      : {}),
                    ...(addonParams.providerOptions
                      ? { provider_options: addonParams.providerOptions }
                      : {}),
                    ...(addonParams.enableAudio !== undefined
                      ? { enable_audio: addonParams.enableAudio }
                      : {}),
                  }
                : {
                    aspect_ratio:
                      node.data.aspectRatio ??
                      videoModel?.limits?.allowedAspectRatios?.[0] ??
                      "16:9",
                    resolution:
                      node.data.resolution ??
                      supportedResolutions(videoModel)[0] ??
                      "720p",
                    ...(videoModel?.limits?.durationMode === "auto"
                      ? {}
                      : {
                          duration:
                            node.data.duration ??
                            videoModel?.limits?.defaultDuration ??
                            5,
                        }),
                  }),
              ...(node.data.enableAudio !== undefined
                ? { enable_audio: node.data.enableAudio }
                : {}),
            })
          : await createImageGenerationJob(accessToken, {
              ...common,
              ...(imageModelId ? { model: imageModelId } : {}),
              ...(providerFraming ? { aspect_ratio_mode: "provider" } : {}),
              ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
              ...(imageSettings.resolution
                ? { resolution: imageSettings.resolution }
                : {}),
              ...(!providerFraming && imageSettings.size
                ? { size: imageSettings.size }
                : {}),
              ...(imageSettings.inputFidelity
                ? { input_fidelity: imageSettings.inputFidelity }
                : {}),
              ...(imageSettings.quality
                ? { quality: imageSettings.quality }
                : {}),
              thinking_level: imageSettings.thinkingLevel,
              output_format: imageSettings.outputFormat,
              background: imageSettings.background,
              output_compression: imageSettings.outputCompression,
              complexity: imageSettings.complexity,
              moderation: imageSettings.moderation,
              frame_count: imageSettings.frameCount,
              frame_duration_ms: imageSettings.frameDurationMs,
              svg: imageSettings.svg,
            });
        updateNodeData(nodeId, {
          status: job.status === "queued" ? "queued" : "running",
          jobId: job.id,
          error: undefined,
        });
        await persistNow().catch(() => undefined);
      } catch (error) {
        updateNodeData(nodeId, {
          status: "failed",
          jobId: undefined,
          error: sanitizeErrorMessage(error, "生成任务创建失败。"),
        });
      } finally {
        activeRunsRef.current.delete(nodeId);
      }
    },
    [
      nodesRef,
      edgesRef,
      addonHost,
      ensureFresh,
      accessToken,
      canvas.id,
      canvas.projectId,
      persistNow,
      resolveIncomingImages,
      updateNodeData,
      imageModels,
      videoModels,
    ],
  );

  return runNode;
}
