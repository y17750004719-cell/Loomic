import { GeneratorComposer } from "@/components/canvas/generator-composer";
import { ImageGeneratorControls } from "@/components/canvas/image-generator-controls";
import { VideoGeneratorControls } from "@/components/canvas/video-generator-controls";
import { VideoGeneratorFrames } from "@/components/canvas/video-generator-frames";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { sanitizeErrorMessage } from "@/lib/error-message";
import { supportedResolutions } from "@/lib/media-display-dimensions";
import {
  type ImageSettingsValue,
  calculateImageSizeForModel,
  getImageParameterChoices,
  normalizeImageOutputOptionsForModel,
  resolveImageOptionsForModel,
} from "@/providers/image-options";
import { Image as ImageIcon, ImageUp } from "lucide-react";
import { useRef, useState } from "react";
import type { WorkflowNodeData } from "../types";
import { useWorkflowCanvas } from "../workflow-context";

export function GenerationComposer({
  id,
  data,
  isVideo,
  panelPosition,
}: {
  id: string;
  data: WorkflowNodeData;
  isVideo: boolean;
  panelPosition: { x: number; y: number };
}) {
  const {
    viewportBounds,
    imageModels,
    videoModels,
    availableImages,
    updateNodeData,
    resolveIncomingImages,
    runNode,
    startImageSelection,
    uploadImage,
  } = useWorkflowCanvas();
  const models = isVideo ? videoModels : imageModels;
  const model = data.model ?? models[0]?.id ?? "";
  const imageModel = imageModels.find((item) => item.id === model);
  const videoModel = videoModels.find((item) => item.id === model);
  const imageCapabilities = imageModel?.imageCapabilities;
  const loading = data.status === "queued" || data.status === "running";
  const incoming = resolveIncomingImages(id);
  const imageMode = incoming.length ? "image-to-image" : "text-to-image";
  const inputRef = useRef<HTMLInputElement>(null);
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showParamsPopover, setShowParamsPopover] = useState(false);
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
  const ratio =
    Object.entries(choices.ratios).find(
      ([, value]) => value === (data.aspectRatio ?? "1:1"),
    )?.[0] ?? "custom";
  const customRatio = data.aspectRatio ?? "1:1";
  const outputOptions: ImageSettingsValue = {
    quality: data.quality,
    outputFormat: data.outputFormat,
    providerOptions: data.providerOptions,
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
  const quality = normalizedOutputOptions.quality ?? data.quality ?? "high";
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
      dimensions = calculateImageSizeForModel(
        { model, ratio, customRatio, resolution, ...normalizedOutputOptions },
        imageModel,
      );
    } catch (error) {
      sizeError = sanitizeErrorMessage(error, "图像参数无效");
    }
    if (data.outputFormat === "svg" && !choices.formats.includes("svg"))
      sizeError = "此模型当前模式不支持 SVG；请移除参考图或切换输出格式。";
  }
  const changeImageModel = (nextModel: string) => {
    const info = imageModels.find((item) => item.id === nextModel);
    const output = normalizeImageOutputOptionsForModel(
      info,
      outputOptions,
      imageMode,
    );
    const options = resolveImageOptionsForModel(
      { model: nextModel, ...output },
      info,
    );
    patch({
      model: nextModel,
      aspectRatio: options.aspectRatio,
      resolution: options.resolution,
      quality: output.quality,
      thinkingLevel:
        info?.imageCapabilities?.defaultThinkingLevel ??
        info?.imageCapabilities?.thinkingLevels?.[0],
      ...output,
    });
  };
  const changeVideoModel = (nextModel: string) => {
    const info = videoModels.find((item) => item.id === nextModel);
    patch({
      model: nextModel,
      aspectRatio: info?.limits?.allowedAspectRatios?.[0] ?? "16:9",
      duration:
        info?.limits?.defaultDuration ??
        info?.limits?.allowedDurations?.[0] ??
        5,
      resolution: supportedResolutions(info)[0] ?? "720p",
    });
    setShowModelDropdown(false);
  };
  return (
    <GeneratorComposer
      kind={isVideo ? "video" : "image"}
      position={panelPosition}
      viewportBounds={viewportBounds}
      prompt={data.prompt ?? ""}
      onPromptChange={(prompt) => patch({ prompt })}
      onGenerate={() => runNode(id)}
      loading={loading}
      uploading={data.uploading === true}
      references={
        isVideo ? (
          <fieldset disabled={loading || data.uploading}>
            <VideoGeneratorFrames
              firstFrame={
                data.firstFrameUrl
                  ? {
                      dataUrl: data.firstFrameUrl,
                      file: new File([], "first-frame.png"),
                    }
                  : null
              }
              lastFrame={
                data.lastFrameUrl
                  ? {
                      dataUrl: data.lastFrameUrl,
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
        ) : (
          <div className="mb-1 flex gap-2 overflow-x-auto px-1 py-1">
            {incoming.map(
              (image) =>
                image.imageUrl && (
                  <img
                    key={image.assetId}
                    src={image.imageUrl}
                    alt={image.label}
                    className="h-16 w-16 shrink-0 rounded-xl object-cover"
                  />
                ),
            )}
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              disabled={
                !canUseImageInputs ||
                svgTextOnly ||
                incoming.length >= maxInputImages
              }
              className="hidden"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) uploadImage(id, file);
                event.currentTarget.value = "";
              }}
            />
            <DropdownMenu>
              <DropdownMenuTrigger
                type="button"
                disabled={
                  data.uploading ||
                  loading ||
                  !canUseImageInputs ||
                  svgTextOnly ||
                  incoming.length >= maxInputImages
                }
                aria-label="上传参考图"
                className="flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-muted/60 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                <ImageUp size={16} />
                上传图片
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                positionerClassName="z-[110]"
                className="w-44"
              >
                <DropdownMenuItem
                  disabled={data.uploading || loading}
                  onClick={() => inputRef.current?.click()}
                >
                  <ImageUp aria-hidden="true" />
                  上传图片
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={
                    availableImages.length === 0 ||
                    data.uploading === true ||
                    loading ||
                    !canUseImageInputs ||
                    svgTextOnly ||
                    incoming.length >= maxInputImages
                  }
                  onClick={() => startImageSelection(id)}
                >
                  <ImageIcon aria-hidden="true" />
                  从画布选择
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )
      }
      notice={
        <>
          {data.uploading && (
            <output className="block px-2 py-1 text-xs text-muted-foreground">
              正在上传参考图…
            </output>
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
            !data.prompt?.trim() ||
            loading ||
            data.uploading === true ||
            !videoModel
          }
          onGenerate={() => runNode(id)}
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
          dimensions={dimensions}
          sizeError={sizeError}
          loading={loading}
          prompt={data.prompt ?? ""}
          models={imageModels}
          currentModel={imageModel}
          choices={choices}
          uploading={data.uploading === true}
          handleAspectRatioChange={(nextRatio, nextResolution = resolution) =>
            patch({
              aspectRatio: choices.ratios[nextRatio] ?? customRatio,
              resolution: nextResolution,
            })
          }
          handleCustomRatioChange={(aspectRatio) => patch({ aspectRatio })}
          handleResolutionChange={(resolution) => patch({ resolution })}
          handleQualityChange={(quality) => patch({ quality })}
          handleThinkingLevelChange={(thinkingLevel) =>
            patch({ thinkingLevel })
          }
          handleOutputFormatChange={(outputFormat) =>
            patch(
              normalizeImageOutputOptionsForModel(
                imageModel,
                {
                  ...normalizedOutputOptions,
                  outputFormat:
                    outputFormat as ImageSettingsValue["outputFormat"],
                },
                imageMode,
              ),
            )
          }
          handleOutputOptionsChange={(value) =>
            patch(
              normalizeImageOutputOptionsForModel(imageModel, value, imageMode),
            )
          }
          handleModelChange={changeImageModel}
          handleGenerate={() => runNode(id)}
        />
      )}
    </GeneratorComposer>
  );
}
