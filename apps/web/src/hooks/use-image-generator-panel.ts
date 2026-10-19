import { useCallback, useEffect, useRef, useState } from "react";

import {
  createExcalidrawImageElement,
  fetchAsDataURL,
} from "../lib/canvas-elements";
import {
  type ImageGeneratorData,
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
import { useGenerationErrorHandler } from "./use-generation-error-handler";
import { useGeneratorPanel } from "./use-generator-panel";

type PanelOptions = {
  elementId: string;
  elementBounds: { x: number; y: number; width: number; height: number };
  data: ImageGeneratorData;
  excalidrawApi: ExcalidrawApi;
  accessToken: string;
  canvasScrollZoom: { scrollX: number; scrollY: number; zoom: number };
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
    onClose,
  } = options;
  const [prompt, setPrompt] = useState(data.prompt);
  const [model, setModel] = useState(data.model);
  const [aspectRatio, setAspectRatio] = useState(data.aspectRatio);
  const [quality, setQuality] = useState(data.quality);
  const [loading, setLoading] = useState(data.status === "generating");
  const [error, setError] = useState<string | null>(data.errorMessage ?? null);
  const [models, setModels] = useState<ImageModelInfo[]>([]);
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showRatioDropdown, setShowRatioDropdown] = useState(false);
  const [showQualityDropdown, setShowQualityDropdown] = useState(false);
  const { handleGenerationError } = useGenerationErrorHandler();
  const mountedRef = useRef(true);
  const { panelRef, textareaRef, accessTokenRef, screenX, screenY } =
    useGeneratorPanel({ accessToken, prompt, elementBounds, canvasScrollZoom });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  useEffect(() => {
    const closeDropdowns = (event: MouseEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      setShowModelDropdown(false);
      setShowRatioDropdown(false);
      setShowQualityDropdown(false);
    };
    document.addEventListener("mousedown", closeDropdowns);
    return () => document.removeEventListener("mousedown", closeDropdowns);
  }, [panelRef]);

  const currentModel = models.find((candidate) => candidate.id === model);
  const handleAspectRatioChange = useCallback(
    (ratio: string) => {
      setAspectRatio(ratio);
      setShowRatioDropdown(false);
      resizeImageGeneratorElement(excalidrawApi, elementId, ratio);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        aspectRatio: ratio,
      });
    },
    [excalidrawApi, elementId],
  );
  const handleQualityChange = useCallback(
    (nextQuality: string) => {
      setQuality(nextQuality);
      setShowQualityDropdown(false);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        quality: nextQuality,
      });
    },
    [excalidrawApi, elementId],
  );
  const handleModelChange = useCallback(
    (nextModel: string) => {
      setModel(nextModel);
      setShowModelDropdown(false);
      updateImageGeneratorElement(excalidrawApi, elementId, {
        model: nextModel,
      });
    },
    [excalidrawApi, elementId],
  );
  const handleGenerate = useCallback(async () => {
    if (!prompt.trim() || loading) return;
    setLoading(true);
    setError(null);
    updateImageGeneratorElement(excalidrawApi, elementId, {
      status: "generating",
      prompt: prompt.trim(),
      model,
      aspectRatio,
      quality,
    });

    try {
      const connectionId = models.find(
        (candidate) => candidate.id === model,
      )?.connectionId;
      const result = await generateImageDirect(
        accessTokenRef.current,
        prompt.trim(),
        {
          model,
          ...(connectionId ? { connectionId } : {}),
          aspectRatio,
          quality,
        },
      );
      let dataURL: string;
      try {
        dataURL = await fetchAsDataURL(result.url);
      } catch (initialError) {
        if (!result.assetId) throw initialError;
        const refreshed = await getAssetUrl(
          accessTokenRef.current,
          result.assetId,
        );
        dataURL = await fetchAsDataURL(refreshed.url);
      }
      // Closing the panel must not discard an image already paid for upstream.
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
        storageUrl: result.url,
      });
      const elements = excalidrawApi
        .getSceneElements()
        .map((element) =>
          element.id === elementId ? { ...element, isDeleted: true } : element,
        );
      excalidrawApi.updateScene({
        elements: [...elements, imageElement],
        captureUpdate: "IMMEDIATELY",
      });
      if (mountedRef.current) onClose();
    } catch (err) {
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
    }
  }, [
    prompt,
    loading,
    model,
    aspectRatio,
    quality,
    models,
    excalidrawApi,
    elementId,
    elementBounds,
    onClose,
    handleGenerationError,
    accessTokenRef,
  ]);

  return {
    prompt,
    setPrompt,
    model,
    aspectRatio,
    quality,
    loading,
    error,
    models,
    currentModel,
    showModelDropdown,
    setShowModelDropdown,
    showRatioDropdown,
    setShowRatioDropdown,
    showQualityDropdown,
    setShowQualityDropdown,
    panelRef,
    textareaRef,
    screenX,
    screenY,
    handleAspectRatioChange,
    handleQualityChange,
    handleModelChange,
    handleGenerate,
  };
}
