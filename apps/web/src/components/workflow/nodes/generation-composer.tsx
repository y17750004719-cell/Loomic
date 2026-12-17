import { GeneratorComposer } from "@/components/canvas/generator-composer";
import { ImageGeneratorControls } from "@/components/canvas/image-generator-controls";
import { VideoGeneratorControls } from "@/components/canvas/video-generator-controls";
import { VideoGeneratorFrames } from "@/components/canvas/video-generator-frames";
import { ImageLightbox } from "@/components/chat/image-lightbox";
import { mediaModelGroups } from "@/components/media/media-model-groups";
import { SortableAttachmentStrip } from "@/components/ui/motif/sortable-attachment-strip";
import { sanitizeErrorMessage } from "@/lib/error-message";
import { localMediaUrl } from "@/lib/local-media-url";
import { supportedResolutions } from "@/lib/media-display-dimensions";
import { getVideoAddon, mediaAddons } from "@/providers/addons";
import {
  type ImageSettingsValue,
  type WorkflowImageSettings,
  calculateImageSizeForModel,
  getImageParameterChoices,
  normalizeWorkflowImageSettings,
  readWorkflowImageSettings,
} from "@/providers/image-options";
import {
  IMAGE_ASPECT_RATIO_AUTO,
  UNSUPPORTED_PROVIDER_IMAGE_ASPECT_RATIO,
  composeWorkflowPrompt,
  isLayerDecompositionOnlyModel,
  isMidjourneyModelId,
  midjourneyVersionOptions,
  mjParamsSchema,
  parseMidjourneyModelId,
  toMidjourneyModelId,
} from "@loomic/shared";
import { useEffect, useRef, useState } from "react";
import { MidjourneyAdvanced } from "../midjourney/midjourney-advanced";
import { MidjourneyGeneratorControls } from "../midjourney/midjourney-generator-controls";
import { applyMidjourneyVersionPatch } from "../midjourney/midjourney-param-helpers";
import type { ImageReference, WorkflowNodeData } from "../types";
import { getWorkflowNodeBlockingState } from "../utils/node-blocking";
import {
  resolveOrderedNodeReferences,
  resolveOrderedNodeTextReferences,
} from "../utils/reference-order";
import { useWorkflowCanvas } from "../workflow-context";
import { ReferenceImageMenu } from "./reference-image-menu";
import { TextReferenceStrip } from "./text-reference-strip";

export function GenerationComposer({
  id,
  data,
  isVideo,
  position,
  forceMidjourney = false,
  onCloseMjEditor,
}: {
  id: string;
  data: WorkflowNodeData;
  isVideo: boolean;
  position: { x: number; y: number };
  forceMidjourney?: boolean;
  onCloseMjEditor?: () => void;
}) {
  const {
    imageModels: allImageModels,
    midjourneyConnections = [],
    openProviderSettings,
    videoModels,
    updateNodeData,
    nodesRef,
    edgesRef,
    reorderNodeReferences,
    removeNodeReference,
    runNode,
    uploadImage,
    imageConnection,
  } = useWorkflowCanvas();
  const imageModels = allImageModels.filter(
    (model) => !isLayerDecompositionOnlyModel(model.imageCapabilities),
  );
  const models = isVideo ? videoModels : imageModels;
  const forcedMidjourney =
    forceMidjourney && (!data.model || isMidjourneyModelId(data.model));
  const model = forcedMidjourney
    ? toMidjourneyModelId(data.mjParams?.version ?? "v7")
    : (data.model ?? models[0]?.id ?? "");
  const isMidjourney =
    !isVideo && (forcedMidjourney || isMidjourneyModelId(model));
  const [advanced, setAdvanced] = useState(false);
  const mjParams = mjParamsSchema.parse({
    version: parseMidjourneyModelId(model) ?? "v7",
    stylize: 100,
    chaos: 0,
    weird: 0,
    iw: 1,
    sw: 0,
    ...data.mjParams,
  });
  const singleMjConnection =
    midjourneyConnections.length === 1 ? midjourneyConnections[0] : undefined;
  const resolvedMjParams =
    mjParams.connectionId || !singleMjConnection
      ? mjParams
      : { ...mjParams, connectionId: singleMjConnection.connectionId };
  const validMjConnection = midjourneyConnections.some(
    (connection) => connection.connectionId === resolvedMjParams.connectionId,
  );
  const validMjVersion =
    resolvedMjParams.version !== "custom" ||
    Boolean(resolvedMjParams.customVersion);
  const imageGroups = mediaModelGroups(imageModels);
  const mjGroup = {
    id: "midjourney",
    label: "Midjourney",
    models: midjourneyVersionOptions().map((item) => ({
      id: item.id,
      name: item.label,
      keywords: [item.category, item.version],
    })),
  };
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
  const node = nodesRef.current.find((item) => item.id === id);
  const incoming = node
    ? resolveOrderedNodeReferences(node, nodesRef.current, edgesRef.current)
    : [];
  const incomingTexts = resolveOrderedNodeTextReferences(
    id,
    nodesRef.current,
    edgesRef.current,
  );
  const textCount = incomingTexts.filter(({ summary }) => summary).length;
  const canSubmit = Boolean(composeWorkflowPrompt(incomingTexts, data.prompt));
  const textReferences = incomingTexts.length > 0 && (
    <TextReferenceStrip id={id} references={incomingTexts} disabled={blocked} />
  );
  const [preview, setPreview] = useState<ImageReference | null>(null);
  const referenceLimit = isMidjourney
    ? 5
    : isVideo
      ? (videoModel?.limits?.maxInputImages ?? 2)
      : (imageCapabilities?.maxInputImages ?? 14);
  const orderedReferences = (
    <SortableAttachmentStrip
      label="参考图片"
      items={incoming.map((image, index) => ({
        id: image.key,
        name: image.label,
        src: image.imageUrl,
        size: "md",
        badge:
          isVideo && index === 0
            ? "首帧"
            : isVideo && referenceLimit === 2 && index === 1
              ? "尾帧"
              : index + 1,
        onPreview: () => setPreview(image),
        ...(!blocked && removeNodeReference
          ? { onRemove: () => removeNodeReference(id, image.key) }
          : {}),
      }))}
      onReorder={
        !blocked && reorderNodeReferences
          ? (from, to) => {
              const fromKey = incoming[from]?.key;
              const toKey = incoming[to]?.key;
              if (fromKey && toKey) reorderNodeReferences(id, fromKey, toKey);
            }
          : undefined
      }
    />
  );
  const imageMode = incoming.length ? "image-to-image" : "text-to-image";
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showParamsPopover, setShowParamsPopover] = useState(false);
  const [videoOptionsValid, setVideoOptionsValid] = useState(true);
  const patch = (value: Partial<WorkflowNodeData>) => updateNodeData(id, value);
  const changeMjParams = (value: Partial<typeof resolvedMjParams>) => {
    const next = mjParamsSchema.safeParse({ ...resolvedMjParams, ...value });
    if (next.success)
      patch({ mjParams: next.data, aspectRatio: next.data.aspectRatio });
  };
  const connectedAssets = new Set(
    incoming.map((reference) => reference.assetId),
  );
  const mjImageCount =
    incoming.length +
    resolvedMjParams.imageRefs.filter(
      (assetId) => !connectedAssets.has(assetId),
    ).length;
  useEffect(() => {
    if (isMidjourney && !data.mjParams?.connectionId && singleMjConnection) {
      updateNodeData(id, {
        mjParams: mjParamsSchema.parse({
          ...data.mjParams,
          version:
            parseMidjourneyModelId(model) ?? data.mjParams?.version ?? "v7",
          connectionId: singleMjConnection.connectionId,
        }),
      });
    }
  }, [
    data.mjParams,
    id,
    isMidjourney,
    model,
    singleMjConnection,
    updateNodeData,
  ]);
  const choices = getImageParameterChoices(model, imageModel, imageMode);
  const [customRatioDraft, setCustomRatioDraft] = useState<string>();
  const normalized = isVideo
    ? {}
    : normalizeWorkflowImageSettings(model, imageModel, data, imageMode);
  const resolution = isVideo
    ? (data.resolution ?? "720p")
    : (normalized.resolution ?? "");
  const aspectRatio = customRatioDraft ?? normalized.aspectRatio;
  const ratio =
    customRatioDraft === undefined &&
    (aspectRatio === IMAGE_ASPECT_RATIO_AUTO ||
      (aspectRatio && Object.values(choices.ratios).includes(aspectRatio)))
      ? aspectRatio
      : "custom";
  const customRatio =
    ratio === IMAGE_ASPECT_RATIO_AUTO ? "1:1" : (aspectRatio ?? "1:1");
  const patchImageSettings = (value: WorkflowImageSettings) =>
    patch(
      readWorkflowImageSettings(
        normalizeWorkflowImageSettings(model, imageModel, value, imageMode),
      ),
    );
  const previousImageMode = useRef(imageMode);
  useEffect(() => {
    if (isVideo || !imageModel || previousImageMode.current === imageMode)
      return;
    previousImageMode.current = imageMode;
    updateNodeData(
      id,
      readWorkflowImageSettings(
        normalizeWorkflowImageSettings(model, imageModel, data, imageMode),
      ),
    );
  }, [data, id, imageMode, imageModel, isVideo, model, updateNodeData]);
  const maxInputImages = isMidjourney
    ? 5
    : (imageCapabilities?.maxInputImages ?? 14);
  const canUseImageInputs =
    imageCapabilities?.inputModes.includes("image-to-image") ?? true;
  let dimensions: { width: number; height: number } | undefined;
  let sizeError: string | null = null;
  if (!isVideo && !isMidjourney) {
    try {
      if (ratio !== IMAGE_ASPECT_RATIO_AUTO)
        dimensions = calculateImageSizeForModel(
          {
            model,
            ...normalized,
            aspectRatio,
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
  }
  const changeImageModel = (nextModel: string) => {
    const info = imageModels.find((item) => item.id === nextModel);
    if (nextModel === model) return;
    setCustomRatioDraft(undefined);
    const saved = data.imageSettingsByModel ?? {};
    const next = Object.hasOwn(saved, nextModel) ? saved[nextModel] : undefined;
    const history = Object.fromEntries(
      [
        ...Object.entries(saved).filter(([id]) => id !== model),
        ...(model && !isMidjourney
          ? [
              [
                model,
                data.model === undefined && saved[model]
                  ? saved[model]
                  : readWorkflowImageSettings(data),
              ] as const,
            ]
          : []),
      ].slice(-24),
    );
    const nextVersion = parseMidjourneyModelId(nextModel);
    if (nextVersion) {
      const inheritedRatio = mjParamsSchema.shape.aspectRatio.safeParse(
        data.aspectRatio,
      );
      const params = applyMidjourneyVersionPatch(
        data.mjParams ??
          mjParamsSchema.parse({
            connectionId: midjourneyConnections[0]?.connectionId,
            ...(inheritedRatio.success
              ? { aspectRatio: inheritedRatio.data }
              : {}),
          }),
        nextVersion,
      );
      patch({
        ...(forceMidjourney ? {} : { model: nextModel }),
        mjParams: params,
        aspectRatio: params.aspectRatio,
        imageSettingsByModel: history,
      });
      return;
    }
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
      dataAttribute={isMidjourney ? "mj" : undefined}
      rigid={isMidjourney}
      belowBar={
        isMidjourney && advanced ? (
          <MidjourneyAdvanced
            params={resolvedMjParams}
            prompt={data.prompt ?? ""}
            change={changeMjParams}
          />
        ) : undefined
      }
      prompt={data.prompt ?? ""}
      placeholder={
        textCount
          ? `已连入 ${textCount} 段上游文本。留空将直接使用上游文本，或继续补充提示词…`
          : undefined
      }
      onPromptChange={(prompt) => patch({ prompt })}
      onGenerate={() => {
        if (
          isMidjourney
            ? validMjConnection &&
              validMjVersion &&
              mjImageCount <= 5 &&
              canSubmit
            : !isVideo || videoOptionsValid
        )
          runNode(id);
      }}
      loading={loading}
      uploading={uploading}
      blocked={blocked}
      references={
        isVideo ? (
          videoAddon && !videoAddon.usesVideoFrames(model) ? (
            textReferences && <div className="px-2 pt-2">{textReferences}</div>
          ) : (
            <VideoGeneratorFrames
              references={
                <>
                  {textReferences}
                  {orderedReferences}
                </>
              }
              firstFrame={Boolean(data.firstFrameAssetId)}
              lastFrame={Boolean(data.lastFrameAssetId)}
              disabled={blocked || incoming.length >= referenceLimit}
              onUpload={(file, slot) => uploadImage(id, file, slot)}
            />
          )
        ) : (
          <>
            {textReferences}
            {orderedReferences}
            <ReferenceImageMenu
              nodeId={id}
              label="上传图片"
              ariaLabel="上传参考图"
              disabled={
                blocked ||
                !canUseImageInputs ||
                incoming.length >= maxInputImages
              }
            />
          </>
        )
      }
      notice={
        <>
          {preview && (
            <ImageLightbox
              src={localMediaUrl("", preview.assetId)}
              alt={preview.label}
              onClose={() => setPreview(null)}
            />
          )}
          {data.uploading && (
            <output className="block px-2 py-1 text-xs text-muted-foreground">
              正在上传参考图…
            </output>
          )}
          {isMidjourney && !validMjConnection && (
            <p role="note" className="px-3 py-1 text-xs text-muted-foreground">
              所选 Midjourney 连接已禁用或移除。
              <button
                type="button"
                className="ml-2 underline"
                onClick={() => void openProviderSettings?.()}
              >
                前往设置
              </button>
            </p>
          )}
          {isMidjourney && mjImageCount > 5 && (
            <p role="note" className="px-3 py-1 text-xs text-muted-foreground">
              Midjourney 垫图最多支持 5 张，当前已连接 {mjImageCount}{" "}
              张。请手动移除多余参考图或切回普通模型。
            </p>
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
          {data.error && data.status !== "failed" && (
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
            (!canSubmit &&
              (!videoAddon || videoAddon.requiresVideoPrompt(model))) ||
            loading ||
            blocked ||
            !videoModel
          }
          onGenerate={() => {
            if (!isVideo || videoOptionsValid) runNode(id);
          }}
        />
      ) : isMidjourney ? (
        <MidjourneyGeneratorControls
          model={model}
          groups={forceMidjourney ? [] : imageGroups}
          params={resolvedMjParams}
          connections={midjourneyConnections}
          advanced={advanced}
          loading={loading}
          disabled={
            blocked ||
            uploading ||
            !validMjConnection ||
            !validMjVersion ||
            mjImageCount > 5 ||
            !canSubmit
          }
          changeModel={changeImageModel}
          changeParams={changeMjParams}
          onAdvanced={() => setAdvanced((open) => !open)}
          onGenerate={() => runNode(id)}
          onSettings={() => void openProviderSettings?.()}
          {...(onCloseMjEditor ? { onEdit: onCloseMjEditor } : {})}
        />
      ) : (
        <ImageGeneratorControls
          model={model}
          ratio={ratio}
          customRatio={customRatio}
          resolution={resolution}
          quality={normalized.quality ?? ""}
          thinkingLevel={normalized.thinkingLevel ?? "medium"}
          outputFormat={normalized.outputFormat}
          outputOptions={normalized}
          imageMode={imageMode}
          dimensions={dimensions}
          sizeError={sizeError}
          loading={loading}
          canSubmit={canSubmit}
          models={imageModels}
          groups={[
            ...imageGroups,
            ...(midjourneyConnections.length ? [mjGroup] : []),
          ]}
          currentModel={imageModel}
          choices={choices}
          uploading={uploading || pendingConnection}
          handleAspectRatioChange={(
            aspectRatio,
            nextResolution = resolution,
          ) => {
            setCustomRatioDraft(undefined);
            patchImageSettings({
              ...normalized,
              aspectRatio,
              aspectRatioMode: undefined,
              resolution: nextResolution,
              size: undefined,
            });
          }}
          handleCustomRatioChange={(aspectRatio) => {
            setCustomRatioDraft(aspectRatio);
            patchImageSettings({
              ...normalized,
              aspectRatio,
              aspectRatioMode: undefined,
              size: undefined,
            });
          }}
          handleResolutionChange={(resolution) =>
            patchImageSettings({ ...normalized, resolution, size: undefined })
          }
          handleQualityChange={(quality) =>
            patchImageSettings({ ...normalized, quality })
          }
          handleThinkingLevelChange={(thinkingLevel) =>
            patchImageSettings({ ...normalized, thinkingLevel })
          }
          handleOutputFormatChange={(outputFormat) =>
            patchImageSettings({
              ...normalized,
              outputFormat: outputFormat as ImageSettingsValue["outputFormat"],
              ...(outputFormat === "gif" ? { size: undefined } : {}),
              ...(outputFormat === "gif" && choices.resolutions.includes("auto")
                ? { resolution: "auto" }
                : {}),
            })
          }
          handleOutputOptionsChange={(value) => {
            setCustomRatioDraft(undefined);
            patchImageSettings({
              ...value,
              thinkingLevel: normalized.thinkingLevel,
            });
          }}
          handleModelChange={changeImageModel}
          handleGenerate={() => runNode(id)}
        />
      )}
    </GeneratorComposer>
  );
}
