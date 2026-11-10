import {
  type ElementConnection,
  type ImageOutputOptions,
  isZhenzhenImageModel,
} from "@loomic/shared";
import { useCallback, useEffect, useState } from "react";

import {
  createExcalidrawImageElement,
  fetchAsDataURL,
  getConnectedImageInputsWithIds,
  replaceGeneratorWithMedia,
} from "../lib/canvas-elements";
import {
  type ImageGeneratorData,
  type ImageGeneratorReferenceInput,
  getStoredImageOptions,
  getStoredImageOutputOptions,
  resizeImageGeneratorElement,
  updateImageGeneratorElement,
} from "../lib/canvas-image-generator";
import { sanitizeErrorMessage } from "../lib/error-message";
import type { ExcalidrawApi } from "../lib/excalidraw-types";
import type { ImageModelInfo } from "../lib/server-api";
import {
  fetchImageModels,
  generateImageDirect,
  getAssetUrl,
} from "../lib/server-api";
import {
  calculateImageSizeForModel,
  getImageParameterChoices,
  normalizeImageOutputOptionsForModel,
  resolveImageOptionsForModel,
} from "../providers/image-options";
import { useGenerationErrorHandler } from "./use-generation-error-handler";
import { useGeneratorPanel } from "./use-generator-panel";

type PanelOptions = {
  elementId: string;
  elementBounds: { x: number; y: number; width: number; height: number };
  data: ImageGeneratorData;
  excalidrawApi: ExcalidrawApi;
  accessToken: string;
  canvasScrollZoom: { scrollX: number; scrollY: number; zoom: number };
  connections?: readonly ElementConnection[] | undefined;
  additionalInputImages?: readonly ImageGeneratorReferenceInput[] | undefined;
  onClose: () => void;
};

export function createGeneratorId(): string {
  return (
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  ).slice(0, 20);
}

export function useImageGeneratorPanel(options: PanelOptions) {
  const {
    elementId,
    elementBounds,
    data,
    excalidrawApi,
    accessToken,
    canvasScrollZoom,
    connections,
    additionalInputImages,
    onClose,
  } = options;
  const [prompt, setPromptState] = useState(data.prompt);
  const [model, setModel] = useState(data.model);
  const [initialOptions] = useState(() => getStoredImageOptions(data));
  const [ratio, setRatio] = useState(initialOptions.ratio);
  const [customRatio, setCustomRatio] = useState(
    initialOptions.customRatio ?? "16:9",
  );
  const [resolution, setResolution] = useState(initialOptions.resolution);
  const [quality, setQuality] = useState(initialOptions.quality);
  const [outputOptions, setOutputOptions] = useState(() =>
    getStoredImageOutputOptions(data),
  );
  const outputFormat = outputOptions.outputFormat;
  const [models, setModels] = useState<ImageModelInfo[]>([]);
  const currentModel = models.find((candidate) => candidate.id === model);
  const choices = getImageParameterChoices(model, currentModel);
  let aspectRatio =
    ratio === "custom" ? customRatio : (choices.ratios[ratio] ?? ratio);
  let sizeError: string | null = null;
  let dimensions: { width: number; height: number } | undefined;
  try {
    aspectRatio = resolveImageOptionsForModel(
      {
        model,
        ratio,
        resolution,
        customRatio,
        ...outputOptions,
      },
      currentModel,
    ).aspectRatio;
    dimensions = calculateImageSizeForModel(
      {
        model,
        ratio,
        resolution,
        customRatio,
        outputFormat,
        providerOptions: outputOptions.providerOptions,
      },
      currentModel,
    );
  } catch (error) {
    sizeError = error instanceof Error ? error.message : "宽高比无效";
  }
  const [loading, setLoading] = useState(data.status === "generating");
  const [error, setError] = useState<string | null>(data.errorMessage ?? null);
  const { handleGenerationError } = useGenerationErrorHandler();
  const {
    panelRef,
    textareaRef,
    accessTokenRef,
    abortRef,
    mountedRef,
    screenX,
    screenY,
  } = useGeneratorPanel({
    accessToken,
    prompt,
    elementBounds,
    canvasScrollZoom,
  });

  useEffect(() => {
    setPromptState(data.prompt);
  }, [data.prompt]);

  useEffect(
    () => () => {
      if (
        abortRef.current &&
        excalidrawApi
          .getSceneElements()
          .some(
            (element) =>
              element.id === elementId &&
              element.customData?.status === "generating",
          )
      ) {
        updateImageGeneratorElement(excalidrawApi, elementId, {
          status: "idle",
        });
      }
    },
    [abortRef, excalidrawApi, elementId],
  );

  useEffect(() => {
    let cancelled = false;
    fetchImageModels()
      .then((result) => {
        if (cancelled) return;
        setModels(result.models);
        if (!result.models.some((candidate) => candidate.id === model)) {
          const fallback = result.models[0];
          if (!fallback) return;
          setModel(fallback.id);
          updateImageGeneratorElement(excalidrawApi, elementId, {
            model: fallback.id,
          });
        }
      })
      .catch((err) => console.warn("[image-gen] Failed to fetch models:", err));
    return () => {
      cancelled = true;
    };
  }, [elementId, excalidrawApi, model]);

  const clearNativeSize = useCallback(() => {
    const owner = isZhenzhenImageModel(model) ? "zhenzhen" : "openai";
    const native = outputOptions.providerOptions?.[owner];
    if (!native || typeof native !== "object" || !("size" in native)) return;
    const { size: _, ...providerOptions } = native;
    const next = {
      ...outputOptions,
      providerOptions: { [owner]: providerOptions },
    };
    setOutputOptions(next);
    updateImageGeneratorElement(excalidrawApi, elementId, next);
  }, [model, outputOptions, excalidrawApi, elementId]);
  const setPrompt = useCallback(
    (nextPrompt: string) => {
      setPromptState(nextPrompt);
      updateImageGeneratorElement(
        excalidrawApi,
        elementId,
        { prompt: nextPrompt },
        "EVENTUALLY",
      );
    },
    [excalidrawApi, elementId],
  );
  const handleAspectRatioChange = useCallback(
    (nextRatio: string, nextResolution: string = resolution) => {
      clearNativeSize();
      setRatio(nextRatio);
      setResolution(nextResolution);
      const nextAspect =
        nextRatio === "custom"
          ? customRatio
          : (getImageParameterChoices(model, currentModel).ratios[nextRatio] ??
            nextRatio);
      resizeImageGeneratorElement(excalidrawApi, elementId, nextAspect);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        ratio: nextRatio,
        aspectRatio: nextAspect,
        customRatio,
        resolution: nextResolution,
        quality,
        apiVersion: "v2",
      });
    },
    [
      excalidrawApi,
      elementId,
      customRatio,
      resolution,
      quality,
      model,
      currentModel,
      clearNativeSize,
    ],
  );
  const handleCustomRatioChange = useCallback(
    (value: string) => {
      clearNativeSize();
      setRatio("custom");
      setCustomRatio(value);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        ratio: "custom",
        customRatio: value,
        aspectRatio: value,
        resolution,
        quality,
        apiVersion: "v2",
      });
      try {
        calculateImageSizeForModel({
          model,
          ratio: "custom",
          resolution,
          customRatio: value,
          ...outputOptions,
        });
        resizeImageGeneratorElement(excalidrawApi, elementId, value);
      } catch {
        /* Keep invalid input editable. */
      }
    },
    [
      excalidrawApi,
      elementId,
      resolution,
      quality,
      model,
      outputOptions,
      clearNativeSize,
    ],
  );
  const handleResolutionChange = useCallback(
    (value: string) => {
      clearNativeSize();
      setResolution(value);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        resolution: value,
        ratio,
        quality,
        customRatio,
        apiVersion: "v2",
      });
    },
    [excalidrawApi, elementId, ratio, quality, customRatio, clearNativeSize],
  );
  const handleQualityChange = useCallback(
    (nextQuality: string) => {
      setQuality(nextQuality);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        quality: nextQuality,
        resolution,
        ratio,
        customRatio,
        apiVersion: "v2",
      });
    },
    [excalidrawApi, elementId, resolution, ratio, customRatio],
  );
  const handleOutputOptionsChange = useCallback(
    (value: ImageOutputOptions) => {
      const next = normalizeImageOutputOptionsForModel(currentModel, value);
      setOutputOptions(next);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        outputFormat: next.outputFormat,
        providerOptions: next.providerOptions,
      });
    },
    [currentModel, excalidrawApi, elementId],
  );
  const handleModelChange = useCallback(
    (nextModel: string) => {
      const next = normalizeImageOutputOptionsForModel(
        models.find((candidate) => candidate.id === nextModel),
        outputOptions,
      );
      let base: ReturnType<typeof resolveImageOptionsForModel>;
      try {
        base = resolveImageOptionsForModel(
          {
            model: nextModel,
            ratio,
            resolution,
            quality,
            customRatio,
            ...next,
          },
          models.find((item) => item.id === nextModel),
        );
      } catch {
        base = resolveImageOptionsForModel(
          { model: nextModel },
          models.find((item) => item.id === nextModel),
        );
      }
      if (
        !getImageParameterChoices(
          nextModel,
          models.find((item) => item.id === nextModel),
        ).resolutions.includes(base.resolution)
      )
        base = resolveImageOptionsForModel(
          { model: nextModel, ...next },
          models.find((item) => item.id === nextModel),
        );
      const providerChanged =
        isZhenzhenImageModel(model) || isZhenzhenImageModel(nextModel);
      if (providerChanged || nextModel !== model) {
        setRatio(base.ratio);
        setResolution(base.resolution);
        setQuality(base.quality);
      }
      setModel(nextModel);
      setOutputOptions(next);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        model: nextModel,
        ...base,
        outputFormat: next.outputFormat,
        providerOptions: next.providerOptions,
      });
    },
    [
      models,
      outputOptions,
      excalidrawApi,
      elementId,
      ratio,
      resolution,
      quality,
      customRatio,
      model,
    ],
  );
  const handleOutputFormatChange = useCallback(
    (outputFormat: string) => {
      handleOutputOptionsChange({ ...outputOptions, outputFormat });
    },
    [outputOptions, handleOutputOptionsChange],
  );
  const handleGenerate = useCallback(async () => {
    if (
      !prompt.trim() ||
      sizeError ||
      loading ||
      abortRef.current ||
      !mountedRef.current
    )
      return;
    if (
      !excalidrawApi
        .getSceneElements()
        .some((element) => element.id === elementId && !element.isDeleted)
    )
      return;
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    const activeOutputOptions = normalizeImageOutputOptionsForModel(
      currentModel,
      outputOptions,
    );
    updateImageGeneratorElement(excalidrawApi, elementId, {
      status: "generating",
      prompt: prompt.trim(),
      model,
      aspectRatio,
      quality,
      ratio,
      resolution,
      customRatio,
      apiVersion: "v2",
      ...activeOutputOptions,
    });

    try {
      const connectedInputs = getConnectedImageInputsWithIds(
        excalidrawApi,
        elementId,
        connections,
      );
      const connectedUrls = new Map(
        connectedInputs.map((input) => [input.connectionId, input.url]),
      );
      const orderedInputs: readonly ImageGeneratorReferenceInput[] =
        additionalInputImages ?? data.referenceImages ?? [];
      const orderedConnectionIds = new Set(
        orderedInputs.flatMap((input) =>
          typeof input !== "string" && "connectionId" in input
            ? [input.connectionId]
            : [],
        ),
      );
      const references = [
        ...(data.inputImages ?? []),
        ...(await Promise.all(
          orderedInputs.map(async (input) => {
            if (typeof input === "string") return input;
            if ("connectionId" in input)
              return connectedUrls.get(input.connectionId);
            if (input.dataUrl) return input.dataUrl;
            const asset = await getAssetUrl(
              accessTokenRef.current,
              input.assetId,
              controller.signal,
            );
            return asset.url;
          }),
        )),
        ...connectedInputs
          .filter((input) => !orderedConnectionIds.has(input.connectionId))
          .map((input) => input.url),
      ];
      const resolvedInputImages = await Promise.all(
        [
          ...new Set(references.filter((value): value is string => !!value)),
        ].map((value) =>
          value.startsWith("data:")
            ? value
            : fetchAsDataURL(value, controller.signal),
        ),
      );
      controller.signal.throwIfAborted();
      const connectionId = models.find(
        (candidate) => candidate.id === model,
      )?.connectionId;
      const result = await generateImageDirect(
        accessTokenRef.current,
        prompt.trim(),
        {
          model,
          ...(connectionId ? { connectionId } : {}),
          ratio,
          resolution,
          customRatio,
          apiVersion: "v2",
          quality,
          signal: controller.signal,
          ...activeOutputOptions,
          ...(resolvedInputImages.length
            ? { inputImages: resolvedInputImages }
            : {}),
        },
      );
      controller.signal.throwIfAborted();
      let dataURL: string;
      try {
        dataURL = await fetchAsDataURL(result.url, controller.signal);
      } catch (initialError) {
        controller.signal.throwIfAborted();
        if (!result.assetId) throw initialError;
        const refreshed = await getAssetUrl(
          accessTokenRef.current,
          result.assetId,
          controller.signal,
        );
        controller.signal.throwIfAborted();
        dataURL = await fetchAsDataURL(refreshed.url, controller.signal);
      }
      controller.signal.throwIfAborted();
      if (
        !excalidrawApi
          .getSceneElements()
          .some((element) => element.id === elementId && !element.isDeleted)
      ) {
        return;
      }

      const fileId = createGeneratorId();
      excalidrawApi.addFiles([
        { id: fileId, dataURL, mimeType: result.mimeType, created: Date.now() },
      ]);
      const imageElement = createExcalidrawImageElement({
        fileId,
        ...elementBounds,
        title: prompt.trim().slice(0, 60),
        assetId: result.assetId,
        storageUrl: result.url,
      });
      replaceGeneratorWithMedia(excalidrawApi, elementId, imageElement);
      if (mountedRef.current) onClose();
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error("[image-gen] Generation error:", err);
      const message = sanitizeErrorMessage(
        err,
        "图片生成失败，请重试或更换模型。",
      );
      if (mountedRef.current) {
        if (!handleGenerationError(err)) setError(message);
        setLoading(false);
      }
      updateImageGeneratorElement(excalidrawApi, elementId, {
        status: "error",
        errorMessage: message,
      });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        if (mountedRef.current) setLoading(false);
      }
    }
  }, [
    prompt,
    data.inputImages,
    data.referenceImages,
    additionalInputImages,
    loading,
    model,
    aspectRatio,
    ratio,
    resolution,
    customRatio,
    outputOptions,
    sizeError,
    quality,
    models,
    currentModel,
    excalidrawApi,
    elementId,
    elementBounds,
    onClose,
    handleGenerationError,
    accessTokenRef,
    abortRef,
    mountedRef,
    connections,
  ]);

  return {
    prompt,
    setPrompt,
    model,
    aspectRatio,
    ratio,
    resolution,
    customRatio,
    sizeError,
    quality,
    loading,
    error,
    models,
    currentModel,
    choices,
    panelRef,
    textareaRef,
    screenX,
    screenY,
    handleAspectRatioChange,
    handleCustomRatioChange,
    handleResolutionChange,
    dimensions,
    handleQualityChange,
    handleModelChange,
    outputFormat,
    outputOptions,
    handleOutputFormatChange,
    handleOutputOptionsChange,
    handleGenerate,
  };
}
