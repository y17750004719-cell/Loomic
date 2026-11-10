import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import { type VideoResolution, mediaConnectionData } from "@loomic/shared";
import type { ElementConnection } from "@loomic/shared";
import { useCallback, useEffect, useState } from "react";

import {
  fetchAsDataURL,
  getConnectedImageInputs,
  replaceGeneratorWithMedia,
} from "../lib/canvas-elements";
import {
  type VideoGeneratorData,
  resizeVideoGeneratorElement,
  updateVideoGeneratorElement,
} from "../lib/canvas-video-generator";
import { sanitizeErrorMessage } from "../lib/error-message";
import type { ExcalidrawApi, ExcalidrawElement } from "../lib/excalidraw-types";
import type { VideoModelInfo } from "../lib/server-api";
import { fetchVideoModels, generateVideoDirect } from "../lib/server-api";
import { useGenerationErrorHandler } from "./use-generation-error-handler";
import { useGeneratorPanel } from "./use-generator-panel";

const DURATIONS = [4, 5, 6, 8] as const;
const VIDEO_RESOLUTIONS = ["720p", "1080p", "4k"] as const;

export function supportedResolutions(
  model?: VideoModelInfo,
): readonly VideoResolution[] {
  if (model?.limits?.allowedResolutions)
    return model.limits.allowedResolutions.filter(
      (resolution): resolution is VideoResolution =>
        ["360p", "480p", "720p", "1080p", "4k"].includes(resolution),
    );
  const max = model?.limits?.maxResolution;
  if (max === "2160p") return VIDEO_RESOLUTIONS;
  if (max === "1080p") return VIDEO_RESOLUTIONS.slice(0, 2);
  return VIDEO_RESOLUTIONS.slice(0, 1);
}

type PanelOptions = {
  elementId: string;
  elementBounds: { x: number; y: number; width: number; height: number };
  data: VideoGeneratorData;
  excalidrawApi: ExcalidrawApi;
  accessToken: string;
  canvasScrollZoom: { scrollX: number; scrollY: number; zoom: number };
  connections?: readonly ElementConnection[] | undefined;
  onClose: () => void;
};

export function useVideoGeneratorPanel(options: PanelOptions) {
  const {
    elementId,
    elementBounds,
    data,
    excalidrawApi,
    accessToken,
    canvasScrollZoom,
    connections,
    onClose,
  } = options;
  const [prompt, setPrompt] = useState(data.prompt);
  const [model, setModel] = useState(data.model);
  const [aspectRatio, setAspectRatio] = useState(data.aspectRatio);
  const [duration, setDuration] = useState(data.duration);
  const [resolution, setResolution] = useState(data.resolution);
  const [loading, setLoading] = useState(data.status === "generating");
  const [error, setError] = useState<string | null>(data.errorMessage ?? null);
  const [models, setModels] = useState<VideoModelInfo[]>([]);
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showParamsPopover, setShowParamsPopover] = useState(false);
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

  useEffect(
    () => () => {
      if (abortRef.current) {
        updateVideoGeneratorElement(excalidrawApi, elementId, {
          status: "idle",
        });
      }
    },
    [abortRef, excalidrawApi, elementId],
  );

  useEffect(() => {
    let cancelled = false;
    fetchVideoModels()
      .then((result) => {
        if (cancelled) return;
        setModels(result.models);
        setModel((current) => {
          if (
            result.models.length === 0 ||
            result.models.some((m) => m.id === current)
          ) {
            return current;
          }
          const fallback = result.models[0];
          if (!fallback) return current;
          updateVideoGeneratorElement(excalidrawApi, elementId, {
            model: fallback.id,
          });
          return fallback.id;
        });
      })
      .catch((err) => console.warn("[video-gen] Failed to fetch models:", err));
    return () => {
      cancelled = true;
    };
  }, [excalidrawApi, elementId]);

  useEffect(() => {
    const closeDropdowns = (event: MouseEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      setShowModelDropdown(false);
      setShowParamsPopover(false);
    };
    document.addEventListener("mousedown", closeDropdowns);
    return () => document.removeEventListener("mousedown", closeDropdowns);
  }, [panelRef]);

  const currentModel = models.find((candidate) => candidate.id === model);
  const durationOptions = currentModel?.limits?.allowedDurations ?? DURATIONS;
  const resolutionOptions = supportedResolutions(currentModel);
  const currentPriceRate = currentModel?.pricing?.rates.find(
    (rate) => rate.resolution === resolution,
  );

  const handleAspectRatioChange = useCallback(
    (ratio: string) => {
      setAspectRatio(ratio);
      resizeVideoGeneratorElement(excalidrawApi, elementId, ratio);
      updateVideoGeneratorElement(excalidrawApi, elementId, {
        aspectRatio: ratio,
      });
    },
    [excalidrawApi, elementId],
  );
  const handleDurationChange = useCallback(
    (nextDuration: number) => {
      setDuration(nextDuration);
      updateVideoGeneratorElement(excalidrawApi, elementId, {
        duration: nextDuration,
      });
    },
    [excalidrawApi, elementId],
  );
  const handleResolutionChange = useCallback(
    (nextResolution: VideoResolution) => {
      setResolution(nextResolution);
      updateVideoGeneratorElement(excalidrawApi, elementId, {
        resolution: nextResolution,
      });
    },
    [excalidrawApi, elementId],
  );
  const handleModelChange = useCallback(
    (nextModel: string) => {
      const selected = models.find((candidate) => candidate.id === nextModel);
      const nextDurations = selected?.limits?.allowedDurations ?? DURATIONS;
      const nextDuration = nextDurations.some((allowed) => allowed === duration)
        ? duration
        : (nextDurations[0] ?? duration);
      const nextResolutions = supportedResolutions(selected);
      const nextRatios = selected?.limits?.allowedAspectRatios ?? [
        "16:9",
        "9:16",
      ];
      const nextRatio = nextRatios.includes(aspectRatio)
        ? aspectRatio
        : (nextRatios[0] ?? "16:9");
      const nextResolution = nextResolutions.includes(
        resolution as VideoResolution,
      )
        ? (resolution as VideoResolution)
        : (nextResolutions[0] ?? "720p");
      setAspectRatio(nextRatio);
      resizeVideoGeneratorElement(excalidrawApi, elementId, nextRatio);
      setModel(nextModel);
      setDuration(nextDuration);
      setResolution(nextResolution);
      setShowModelDropdown(false);
      updateVideoGeneratorElement(excalidrawApi, elementId, {
        model: nextModel,
        aspectRatio: nextRatio,
        duration: nextDuration,
        resolution: nextResolution,
      });
    },
    [duration, excalidrawApi, elementId, models, resolution, aspectRatio],
  );

  useEffect(() => {
    if (!currentModel) return;
    if (
      (!currentModel.limits?.durationMode &&
        !durationOptions.some((allowed) => allowed === duration)) ||
      !resolutionOptions.includes(resolution as VideoResolution) ||
      (currentModel.limits?.allowedAspectRatios &&
        !currentModel.limits.allowedAspectRatios.includes(aspectRatio))
    )
      handleModelChange(model);
  }, [
    currentModel,
    durationOptions,
    duration,
    resolutionOptions,
    resolution,
    aspectRatio,
    handleModelChange,
    model,
  ]);

  const handleGenerate = useCallback(
    async (
      firstFrame: { dataUrl: string; file: File } | null,
      lastFrame: { dataUrl: string; file: File } | null,
    ) => {
      if (!prompt.trim() || loading || abortRef.current || !mountedRef.current)
        return;
      if (
        !excalidrawApi
          .getSceneElements()
          .some((element) => element.id === elementId && !element.isDeleted)
      )
        return;
      if (!currentModel) {
        setError("尚未配置可用的视频模型，请先配置视频 Provider。");
        return;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setError(null);
      updateVideoGeneratorElement(excalidrawApi, elementId, {
        status: "generating",
        prompt: prompt.trim(),
        model,
        aspectRatio,
        duration,
        resolution,
      });
      try {
        const inputImages = [
          ...new Set(
            [
              firstFrame?.dataUrl,
              lastFrame?.dataUrl,
              ...getConnectedImageInputs(excalidrawApi, elementId, connections),
            ].filter((value): value is string => Boolean(value)),
          ),
        ];
        const resolvedInputImages = await Promise.all(
          inputImages.map((value) =>
            value.startsWith("data:")
              ? value
              : fetchAsDataURL(value, controller.signal),
          ),
        );
        controller.signal.throwIfAborted();
        const result = await generateVideoDirect(
          accessTokenRef.current,
          prompt.trim(),
          {
            model,
            ...(currentModel?.limits?.durationMode === "auto"
              ? {}
              : { duration }),
            resolution,
            aspectRatio,
            ...(resolvedInputImages.length
              ? { inputImages: resolvedInputImages }
              : {}),
            signal: controller.signal,
          },
        );
        if (controller.signal.aborted) return;
        if (
          !excalidrawApi
            .getSceneElements()
            .some((element) => element.id === elementId && !element.isDeleted)
        )
          return;
        const { convertToExcalidrawElements } = await import(
          "@excalidraw/excalidraw"
        );
        if (controller.signal.aborted) return;
        const newElements = convertToExcalidrawElements([
          {
            type: "embeddable",
            id: crypto.randomUUID(),
            link: result.url,
            ...elementBounds,
            angle: 0,
            strokeColor: "transparent",
            backgroundColor: "transparent",
            fillStyle: "solid",
            strokeWidth: 1,
            strokeStyle: "solid",
            roughness: 0,
            opacity: 100,
            groupIds: [],
            roundness: null,
            boundElements: null,
            frameId: null,
            index: null,
            seed: Math.floor(Math.random() * 2_000_000_000),
            version: 1,
            versionNonce: Math.floor(Math.random() * 2_000_000_000),
            isDeleted: false,
            updated: Date.now(),
            locked: false,
            customData: {
              ...mediaConnectionData("video"),
              isVideo: true,
              mimeType: result.mimeType,
              durationSeconds: result.durationSeconds,
              title: prompt.trim().slice(0, 60),
              prompt: prompt.trim(),
            },
          } satisfies ExcalidrawElementSkeleton,
        ]);
        const media = newElements[0];
        if (media)
          replaceGeneratorWithMedia(
            excalidrawApi,
            elementId,
            media as unknown as ExcalidrawElement,
          );
        onClose();
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("[video-gen] Generation error:", err);
        const message = sanitizeErrorMessage(
          err,
          "视频生成失败，请重试或更换模型。",
        );
        if (!handleGenerationError(err)) setError(message);
        setLoading(false);
        updateVideoGeneratorElement(excalidrawApi, elementId, {
          status: "error",
          errorMessage: message,
        });
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          if (mountedRef.current) setLoading(false);
        }
      }
    },
    [
      prompt,
      loading,
      model,
      aspectRatio,
      duration,
      resolution,
      excalidrawApi,
      elementId,
      elementBounds,
      onClose,
      handleGenerationError,
      currentModel,
      abortRef,
      mountedRef,
      accessTokenRef,
      connections,
    ],
  );

  return {
    prompt,
    setPrompt,
    model,
    aspectRatio,
    duration,
    resolution,
    loading,
    error,
    models,
    currentModel,
    durationOptions,
    resolutionOptions,
    currentPriceRate,
    showModelDropdown,
    setShowModelDropdown,
    showParamsPopover,
    setShowParamsPopover,
    panelRef,
    textareaRef,
    screenX,
    screenY,
    handleAspectRatioChange,
    handleDurationChange,
    handleResolutionChange,
    handleModelChange,
    handleGenerate,
  };
}
