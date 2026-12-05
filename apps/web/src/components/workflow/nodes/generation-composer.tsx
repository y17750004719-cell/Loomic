import {
  GeneratorComposer,
  imageReferenceSize,
} from "@/components/canvas/generator-composer";
import { ImageGeneratorControls } from "@/components/canvas/image-generator-controls";
import { VideoGeneratorControls } from "@/components/canvas/video-generator-controls";
import { VideoGeneratorFrames } from "@/components/canvas/video-generator-frames";
import { sanitizeErrorMessage } from "@/lib/error-message";
import { assetPreviewUrl, localMediaUrl } from "@/lib/local-media-url";
import { supportedResolutions } from "@/lib/media-display-dimensions";
import { getVideoAddon, mediaAddons } from "@/providers/addons";
import {
  type ImageSettingsValue,
  calculateImageSizeForModel,
  getImageParameterChoices,
  normalizeImageOutputOptionsForModel,
  normalizeWorkflowImageSettings,
  readWorkflowImageSettings,
} from "@/providers/image-options";
import { isLayerDecompositionOnlyModel } from "@loomic/shared";
import {
  IMAGE_ASPECT_RATIO_AUTO,
  UNSUPPORTED_PROVIDER_IMAGE_ASPECT_RATIO,
} from "@loomic/shared";
import { useState } from "react";
import type { WorkflowNodeData } from "../types";
import { getWorkflowNodeBlockingState } from "../utils/node-blocking";
import { useWorkflowCanvas } from "../workflow-context";
import { ReferenceImageMenu } from "./reference-image-menu";

export function GenerationComposer({
  id,
  data,
  isVideo,
  position,
}: {
  id: string;
  data: WorkflowNodeData;
  isVideo: boolean;
  position: { x: number; y: number };
}) {
  const {
    imageModels: allImageModels,
    videoModels,
    updateNodeData,
    resolveIncomingImages,
    runNode,
    uploadImage,
    imageConnection,
  } = useWorkflowCanvas();
  const imageModels = allImageModels.filter(
    (model) => !isLayerDecompositionOnlyModel(model.imageCapabilities),
  );
  const models = isVideo ? videoModels : imageModels;
  const model = data.model ?? models[0]?.id ?? "";
  const imageModel = imageModels.find((item) => item.id === model);
  const videoModel = videoModels.find((item) => item.id === model);
  const videoAddon = getVideoAddon(model);
  const output = data.outputs?.find((item) => item.id === data.currentOutputId);
  const followUps =
    isVideo && output
      ? mediaAddons.flatMap((addon) =>
          addon.videoFollowUps(
            { ...output, videoUrl: localMediaUrl("", output.assetId) },
            videoModels.map((item) => item.id),
          ),
        )
      : [];
  const imageCapabilities = imageModel?.imageCapabilities;
  const pendingConnection = imageConnection?.nodeId === id;
  const { loading, uploading, blocked } = getWorkflowNodeBlockingState(
    data,
    pendingConnection,
  );
  const incoming = resolveIncomingImages(id);
  const imageMode = incoming.length ? "image-to-image" : "text-to-image";
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showParamsPopover, setShowParamsPopover] = useState(false);
  const [videoOptionsValid, setVideoOptionsValid] = useState(true);
  const patch = (value: Partial<WorkflowNodeData>) => updateNodeData(id, value);
  const resolutionChoices = getImageParameterChoices(
    model,
    imageModel,
    imageMode,
  ).resolutions;
  const resolution = isVideo
    ? (data.resolution ?? "720p")
    : data.resolution && resolutionChoices.includes(data.resolution)
      ? data.resolution
      : imageCapabilities?.defaultResolution &&
          resolutionChoices.includes(imageCapabilities.defaultResolution)
        ? imageCapabilities.defaultResolution
        : resolutionChoices.includes("2k")
          ? "2k"
          : (resolutionChoices[0] ?? "2k");
  const choices = getImageParameterChoices(
    model,
    imageModel,
    imageMode,
    isVideo ? undefined : resolution,
  );
  const ratioOptions = Object.values(choices.ratios);
  const aspectRatio = ratioOptions.length
    ? (data.aspectRatio ??
      (ratioOptions.includes("1:1") ? "1:1" : ratioOptions[0]))
    : undefined;
  const ratio =
    aspectRatio === IMAGE_ASPECT_RATIO_AUTO ||
    (aspectRatio && ratioOptions.includes(aspectRatio))
      ? aspectRatio
      : "custom";
  const customRatio =
    ratio === IMAGE_ASPECT_RATIO_AUTO ? "1:1" : (aspectRatio ?? "1:1");
  const outputOptions: ImageSettingsValue = {
    aspectRatio: ratioOptions.length ? data.aspectRatio : undefined,
    resolution: data.resolution,
    size: ratio === IMAGE_ASPECT_RATIO_AUTO ? undefined : data.size,
    inputFidelity: data.inputFidelity,
    quality: data.quality,
    outputFormat: data.outputFormat,
    background: data.background,
    outputCompression: data.outputCompression,
    complexity: data.complexity,
    moderation: data.moderation,
    frameCount: data.frameCount,
    frameDurationMs: data.frameDurationMs,
    svg: data.svg,
  };
  const normalizedOutputOptions = normalizeImageOutputOptionsForModel(
    imageModel,
    outputOptions,
    imageMode,
  );
  const patchImageSettings = (value: ImageSettingsValue) =>
    patch({
      ...readWorkflowImageSettings({}),
      thinkingLevel: data.thinkingLevel,
      ...normalizeImageOutputOptionsForModel(imageModel, value, imageMode),
    });
  const quality = choices.qualities.length
    ? (normalizedOutputOptions.quality ?? data.quality ?? "high")
    : "";
  const thinkingLevel =
    imageCapabilities?.thinkingLevels?.find(
      (level) => level === data.thinkingLevel,
    ) ??
    imageCapabilities?.defaultThinkingLevel ??
    imageCapabilities?.thinkingLevels?.[0] ??
    "medium";
  const maxInputImages = imageCapabilities?.maxInputImages ?? 14;
  const canUseImageInputs =
    imageCapabilities?.inputModes.includes("image-to-image") ?? true;
  const svgTextOnly =
    data.outputFormat === "svg" &&
    !getImageParameterChoices(
      model,
      imageModel,
      "image-to-image",
    ).formats.includes("svg");
  let dimensions: { width: number; height: number } | undefined;
  let sizeError: string | null = null;
  if (!isVideo) {
    try {
      if (ratio !== IMAGE_ASPECT_RATIO_AUTO)
        dimensions = calculateImageSizeForModel(
          {
            model,
            resolution,
            ...normalizedOutputOptions,
          },
          imageModel,
        );
    } catch (error) {
      sizeError = sanitizeErrorMessage(error, "图像参数无效");
    }
    if (
      ratio === IMAGE_ASPECT_RATIO_AUTO &&
      !imageCapabilities?.providerAspectRatio
    )
      sizeError = UNSUPPORTED_PROVIDER_IMAGE_ASPECT_RATIO;
    if (data.outputFormat === "svg" && !choices.formats.includes("svg"))
      sizeError = "此模型当前模式不支持 SVG；请移除参考图或切换输出格式。";
  }
  const changeImageModel = (nextModel: string) => {
    const info = imageModels.find((item) => item.id === nextModel);
    if (nextModel === model) return;
    const saved = data.imageSettingsByModel ?? {};
    const next = Object.hasOwn(saved, nextModel) ? saved[nextModel] : undefined;
    const history = Object.fromEntries(
      [
        ...Object.entries(saved).filter(([id]) => id !== model),
        ...(model ? [[model, readWorkflowImageSettings(data)] as const] : []),
      ].slice(-24),
    );
    patch({
      ...readWorkflowImageSettings(
        normalizeWorkflowImageSettings(nextModel, info, next ?? {}, imageMode),
      ),
      model: nextModel,
      imageSettingsByModel: history,
    });
  };
  const changeVideoModel = (nextModel: string) => {
    setVideoOptionsValid(true);
    const info = videoModels.find((item) => item.id === nextModel);
    const addon = getVideoAddon(nextModel);
    patch(
      addon
        ? {
            model: nextModel,
            duration: undefined,
            resolution: undefined,
            aspectRatio: undefined,
            providerOptions: undefined,
            enableAudio: undefined,
            ...(addon.videoProfile(nextModel)?.rules?.operation !== "generate"
              ? { prompt: "" }
              : {}),
          }
        : {
            model: nextModel,
            aspectRatio: info?.limits?.allowedAspectRatios?.[0] ?? "16:9",
            duration:
              info?.limits?.defaultDuration ??
              info?.limits?.allowedDurations?.[0] ??
              5,
            resolution: supportedResolutions(info)[0] ?? "720p",
          },
    );
    setShowModelDropdown(false);
  };
  return (
    <GeneratorComposer
      kind={isVideo ? "video" : "image"}
      position={position}
      prompt={data.prompt ?? ""}
      onPromptChange={(prompt) => patch({ prompt })}
      onGenerate={() => {
        if (!isVideo || videoOptionsValid) runNode(id);
      }}
      loading={loading}
      uploading={uploading}
      blocked={blocked}
      references={
        isVideo ? (
          videoAddon && !videoAddon.usesVideoFrames(model) ? null : (
            <fieldset disabled={blocked}>
              <VideoGeneratorFrames
                firstFrame={
                  data.firstFrameAssetId || data.firstFrameUrl
                    ? {
                        dataUrl: data.firstFrameAssetId
                          ? assetPreviewUrl(data.firstFrameAssetId, 256)
                          : (data.firstFrameUrl ?? ""),
                        file: new File([], "first-frame.png"),
                      }
                    : null
                }
                lastFrame={
                  data.lastFrameAssetId || data.lastFrameUrl
                    ? {
                        dataUrl: data.lastFrameAssetId
                          ? assetPreviewUrl(data.lastFrameAssetId, 256)
                          : (data.lastFrameUrl ?? ""),
                        file: new File([], "last-frame.png"),
                      }
                    : null
                }
                onFirstFrame={(frame) => {
                  if (frame) uploadImage(id, frame.file, "first");
                }}
                onLastFrame={(frame) => {
                  if (frame) uploadImage(id, frame.file, "last");
                }}
              />
            </fieldset>
          )
        ) : (
          <>
            {[
              ...new Map(
                incoming.map((image) => [image.assetId, image]),
              ).values(),
            ].map((image) => (
              <img
                key={image.assetId}
                src={assetPreviewUrl(image.assetId, 256)}
                alt={image.label}
                loading="lazy"
                decoding="async"
                className={`${imageReferenceSize} shrink-0 object-cover`}
              />
            ))}
            <ReferenceImageMenu
              nodeId={id}
              label="上传图片"
              ariaLabel="上传参考图"
              disabled={
                blocked ||
                !canUseImageInputs ||
                svgTextOnly ||
                incoming.length >= maxInputImages
              }
            />
          </>
        )
      }
      notice={
        <>
          {data.uploading && (
            <output className="block px-2 py-1 text-xs text-muted-foreground">
              正在上传参考图…
            </output>
          )}
          {isVideo && output?.providerMetadata && (
            <details className="px-2 py-1 text-xs">
              <summary>视频结果信息</summary>
              <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all">
                {JSON.stringify(output.providerMetadata, null, 2)}
              </pre>
            </details>
          )}
          {isVideo && followUps.length > 0 && (
            <div className="flex flex-wrap gap-2 px-2 py-1">
              {followUps.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  disabled={blocked}
                  className="rounded border border-border px-2 py-1 text-xs hover:bg-muted"
                  onClick={() => {
                    const {
                      inputImages: _images,
                      inputVideo: _video,
                      ...params
                    } = action.params;
                    setVideoOptionsValid(true);
                    patch({
                      model: params.model,
                      prompt: params.prompt,
                      duration: undefined,
                      resolution: undefined,
                      aspectRatio: undefined,
                      enableAudio: undefined,
                      providerOptions: params.providerOptions,
                      firstFrameAssetId: undefined,
                      lastFrameAssetId: undefined,
                      firstFrameUrl: undefined,
                      lastFrameUrl: undefined,
                      error: undefined,
                    });
                  }}
                >
                  {action.label}
                </button>
              ))}
            </div>
          )}
          {data.error && (
            <p
              role="alert"
              className="mb-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
            >
              {data.error}
            </p>
          )}
        </>
      }
    >
      {isVideo ? (
        <VideoGeneratorControls
          enableAudio={data.enableAudio}
          handleAudioChange={(enableAudio) => patch({ enableAudio })}
          providerSettings={
            videoAddon ? (
              <videoAddon.VideoSettings
                key={model}
                model={model}
                value={data}
                onChange={patch}
                onValidityChange={setVideoOptionsValid}
              />
            ) : undefined
          }
          model={model}
          aspectRatio={data.aspectRatio ?? "16:9"}
          duration={data.duration ?? videoModel?.limits?.defaultDuration ?? 5}
          resolution={resolution}
          loading={loading}
          error={null}
          models={videoModels}
          currentModel={videoModel}
          durationOptions={videoModel?.limits?.allowedDurations ?? [4, 5, 6, 8]}
          resolutionOptions={supportedResolutions(videoModel)}
          currentPriceRate={videoModel?.pricing?.rates.find(
            (rate) => rate.resolution === resolution,
          )}
          showModelDropdown={showModelDropdown}
          setShowModelDropdown={setShowModelDropdown}
          showParamsPopover={showParamsPopover}
          setShowParamsPopover={setShowParamsPopover}
          handleAspectRatioChange={(aspectRatio) => patch({ aspectRatio })}
          handleDurationChange={(duration) => patch({ duration })}
          handleResolutionChange={(resolution) => patch({ resolution })}
          handleModelChange={changeVideoModel}
          disabled={
            !videoOptionsValid ||
            (!data.prompt?.trim() &&
              (!videoAddon || videoAddon.requiresVideoPrompt(model))) ||
            loading ||
            blocked ||
            !videoModel
          }
          onGenerate={() => {
            if (!isVideo || videoOptionsValid) runNode(id);
          }}
        />
      ) : (
        <ImageGeneratorControls
          model={model}
          ratio={ratio}
          customRatio={customRatio}
          resolution={resolution}
          quality={quality}
          thinkingLevel={thinkingLevel}
          outputFormat={data.outputFormat}
          outputOptions={normalizedOutputOptions}
          imageMode={imageMode}
          dimensions={dimensions}
          sizeError={sizeError}
          loading={loading}
          prompt={data.prompt ?? ""}
          models={imageModels}
          currentModel={imageModel}
          choices={choices}
          uploading={uploading || pendingConnection}
          handleAspectRatioChange={(nextRatio, nextResolution = resolution) =>
            patch({
              aspectRatio: nextRatio,
              resolution: nextResolution,
              size: undefined,
            })
          }
          handleCustomRatioChange={(aspectRatio) =>
            patch({
              aspectRatio,
              size: undefined,
            })
          }
          handleResolutionChange={(resolution) =>
            patch({
              resolution,
              size: undefined,
            })
          }
          handleQualityChange={(quality) => patch({ quality })}
          handleThinkingLevelChange={(thinkingLevel) =>
            patch({ thinkingLevel })
          }
          handleOutputFormatChange={(outputFormat) =>
            patchImageSettings({
              ...normalizedOutputOptions,
              outputFormat: outputFormat as ImageSettingsValue["outputFormat"],
            })
          }
          handleOutputOptionsChange={patchImageSettings}
          handleModelChange={changeImageModel}
          handleGenerate={() => runNode(id)}
        />
      )}
    </GeneratorComposer>
  );
}
