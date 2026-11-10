"use client";

import { Popover } from "@base-ui/react/popover";
import {
  type ElementConnection,
  filterCanvasConnections,
  getCanvasConnections,
} from "@loomic/shared";
import {
  Check,
  ChevronDown,
  ImageUp,
  Link2,
  MousePointer2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useDragAndDrop } from "../../hooks/use-drag-and-drop";
import { useImageGeneratorPanel } from "../../hooks/use-image-generator-panel";
import {
  fetchAsDataURL,
  getConnectedImageInputsWithIds,
} from "../../lib/canvas-elements";
import {
  type ImageGeneratorData,
  type PersistedImageGeneratorReference,
  updateImageGeneratorElement,
} from "../../lib/canvas-image-generator";
import type { ExcalidrawApi } from "../../lib/excalidraw-types";
import { getAssetUrl, uploadFile } from "../../lib/server-api";
import { getImageOutputSummary } from "../../providers/image-options";
import { ImageProviderSettings } from "../../providers/image-settings";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Input } from "../ui/input";

type ImageGeneratorPanelProps = {
  elementId: string;
  elementBounds: { x: number; y: number; width: number; height: number };
  data: ImageGeneratorData;
  excalidrawApi: ExcalidrawApi;
  accessToken: string;
  projectId: string;
  canvasId: string;
  hidden?: boolean;
  canvasScrollZoom: { scrollX: number; scrollY: number; zoom: number };
  connections?: readonly ElementConnection[];
  canvasPickerActive?: boolean;
  onSelectFromCanvas?: ((elementId: string) => void) | undefined;
  onDeleteConnection?: ((connectionId: string) => void) | undefined;
  onClose: () => void;
};

const QUALITIES = [
  { value: "auto", label: "自动" },
  { value: "max", label: "最高" },
  { value: "xhigh", label: "超高" },
  { value: "high", label: "高" },
  { value: "medium", label: "中" },
  { value: "low", label: "低" },
] as const;

const SIZE_PRESETS: readonly [string, string, string][] = [
  ["square", "1k", "1:1"],
  ["landscape", "1k", "3:2"],
  ["portrait", "1k", "2:3"],
  ["landscape43", "1k", "4:3"],
  ["portrait43", "1k", "3:4"],
  ["story", "1k", "9:16"],
  ["square", "2k", "1:1(2k)"],
  ["wide", "2k", "16:9(2k)"],
  ["story", "2k", "9:16(2k)"],
  ["wide", "4k", "16:9(4k)"],
  ["story", "4k", "9:16(4k)"],
  ["square", "auto", "auto"],
];

type ReferenceImage = PersistedImageGeneratorReference & { dataUrl: string };

function readPersistedReferences(
  value: unknown,
): PersistedImageGeneratorReference[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap<PersistedImageGeneratorReference>((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry))
      return [];
    const reference = entry as Record<string, unknown>;
    if (typeof reference.id !== "string" || !reference.id) return [];
    if (typeof reference.connectionId === "string" && reference.connectionId)
      return [{ id: reference.id, connectionId: reference.connectionId }];
    if (typeof reference.assetId === "string" && reference.assetId)
      return [{ id: reference.id, assetId: reference.assetId }];
    return [];
  });
}

export function ImageGeneratorPanel({
  elementId,
  elementBounds,
  data,
  excalidrawApi,
  accessToken,
  projectId,
  canvasId,
  hidden = false,
  canvasScrollZoom,
  connections,
  canvasPickerActive = false,
  onSelectFromCanvas,
  onDeleteConnection,
  onClose,
}: ImageGeneratorPanelProps) {
  const [refImages, setRefImages] = useState<ReferenceImage[]>(() =>
    readPersistedReferences(data.referenceImages).map((reference) => ({
      ...reference,
      dataUrl: "",
    })),
  );
  const refImagesRef = useRef(refImages);
  const mountedRef = useRef(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const storeImages = useCallback(
    (images: ReferenceImage[], persist = false) => {
      refImagesRef.current = images;
      if (mountedRef.current) setRefImages(images);
      if (persist)
        updateImageGeneratorElement(excalidrawApi, elementId, {
          referenceImages: images.map(
            ({ dataUrl: _, ...reference }) => reference,
          ),
        });
    },
    [excalidrawApi, elementId],
  );
  const {
    prompt,
    setPrompt,
    model,
    ratio,
    resolution,
    customRatio,
    sizeError,
    dimensions,
    quality,
    outputFormat,
    outputOptions,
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
    handleQualityChange,
    handleOutputFormatChange,
    handleOutputOptionsChange,
    handleModelChange,
    handleGenerate,
  } = useImageGeneratorPanel({
    elementId,
    elementBounds,
    data,
    additionalInputImages: refImages,
    excalidrawApi,
    accessToken,
    canvasScrollZoom,
    connections,
    onClose,
  });
  const refInputRef = useRef<HTMLInputElement>(null);
  const refButtonRef = useRef<HTMLButtonElement>(null);
  const wasCanvasPickerActiveRef = useRef(false);
  const dragAndDrop = useDragAndDrop({
    items: refImages,
    onReorder: (images) => storeImages(images, true),
    getId: (image) => image.id,
  });

  useEffect(() => {
    if (wasCanvasPickerActiveRef.current && !canvasPickerActive && !hidden)
      refButtonRef.current?.focus();
    wasCanvasPickerActiveRef.current = canvasPickerActive;
  }, [canvasPickerActive, hidden]);

  useEffect(() => {
    let cancelled = false;

    const elements = excalidrawApi.getSceneElements();
    const connectedInputs = (
      connections
        ? filterCanvasConnections(elements, connections)
        : getCanvasConnections(elements)
    ).filter(
      (input) => input.toElementId === elementId && input.dataType === "image",
    );

    const storedReferences =
      data.referenceImages === undefined
        ? refImagesRef.current.map(({ dataUrl: _, ...reference }) => reference)
        : readPersistedReferences(data.referenceImages);
    const references = storedReferences.filter(
      (image) =>
        !image.connectionId ||
        connectedInputs.some((input) => input.id === image.connectionId),
    );
    references.push(
      ...connectedInputs
        .filter(
          (input) =>
            !references.some(
              (reference) => reference.connectionId === input.id,
            ),
        )
        .map(({ id }) => ({ id: `connection:${id}`, connectionId: id })),
    );
    const referencesChanged =
      JSON.stringify(storedReferences) !== JSON.stringify(references);
    const existingImages = new Map(
      refImagesRef.current.map((image) => [image.id, image]),
    );
    storeImages(
      references.map((reference) => ({
        ...reference,
        dataUrl: existingImages.get(reference.id)?.dataUrl ?? "",
      })),
      referencesChanged,
    );

    void Promise.allSettled(
      references.map(async (reference) => {
        const existing = existingImages.get(reference.id);
        if (!reference.connectionId && existing?.dataUrl) return existing;
        const url = reference.connectionId
          ? getConnectedImageInputsWithIds(
              excalidrawApi,
              elementId,
              connectedInputs.filter(
                (input) => input.id === reference.connectionId,
              ),
            )[0]?.url
          : reference.assetId
            ? (await getAssetUrl(accessToken, reference.assetId)).url
            : undefined;
        if (!url) throw new Error("参考图资源不可用");
        return {
          ...reference,
          dataUrl: url.startsWith("data:") ? url : await fetchAsDataURL(url),
        };
      }),
    ).then((results) => {
      if (cancelled) return;
      const loadedImages = new Map(
        results.flatMap((result) =>
          result.status === "fulfilled"
            ? [[result.value.id, result.value] as const]
            : [],
        ),
      );
      storeImages(
        refImagesRef.current.map(
          (image) => loadedImages.get(image.id) ?? image,
        ),
      );
      setReferenceError(
        results.some((result) => result.status === "rejected")
          ? "部分参考图加载失败，请重新打开面板重试。"
          : null,
      );
    });

    return () => {
      cancelled = true;
    };
  }, [
    connections,
    elementId,
    excalidrawApi,
    accessToken,
    data.referenceImages,
    storeImages,
  ]);

  const uploadReferences = async (files: File[]) => {
    if (!projectId || !canvasId) {
      setUploadError("当前画布信息不可用，无法保存参考图。");
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const results = await Promise.allSettled(
        files.map(async (file) => {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              typeof reader.result === "string"
                ? resolve(reader.result)
                : reject(new Error("参考图读取失败"));
            reader.onerror = () =>
              reject(reader.error ?? new Error("参考图读取失败"));
            reader.readAsDataURL(file);
          });
          const { asset } = await uploadFile(
            accessToken,
            file,
            projectId,
            canvasId,
          );
          return {
            id: `asset:${asset.id}`,
            assetId: asset.id,
            dataUrl,
          };
        }),
      );
      const uploadedImages = results.flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : [],
      );
      const failed = results.some((result) => result.status === "rejected");
      const element = excalidrawApi
        .getSceneElements()
        .find(
          (element) =>
            element.id === elementId &&
            !element.isDeleted &&
            element.customData?.type === "image-generator",
        );
      if (uploadedImages.length > 0 && element) {
        const currentImages =
          !mountedRef.current &&
          element.customData?.referenceImages !== undefined
            ? readPersistedReferences(element.customData.referenceImages).map(
                (reference) => ({ ...reference, dataUrl: "" }),
              )
            : refImagesRef.current;
        storeImages([...currentImages, ...uploadedImages], true);
      }
      if (failed && mountedRef.current)
        setUploadError("部分参考图上传失败，请重试。");
    } finally {
      if (mountedRef.current) setUploading(false);
    }
  };

  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(
    null,
  );
  useEffect(() => {
    const container = document.createElement("div");
    container.setAttribute("data-element-id", elementId);
    container.setAttribute("data-panel-type", "image-generator");
    document.body.appendChild(container);
    setPortalContainer(container);
    return () => {
      container.remove();
    };
  }, [elementId]);

  useEffect(() => {
    if (!portalContainer || hidden) return;
    const positionPanel = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const { width, height } = panel.getBoundingClientRect();
      panel.style.left = `${Math.max(width / 2 + 12, Math.min(screenX, window.innerWidth - width / 2 - 12))}px`;
      panel.style.top = `${Math.max(12, Math.min(screenY, window.innerHeight - height - 12))}px`;
    };
    positionPanel();
    const panel = panelRef.current;
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(positionPanel);
    if (panel) observer?.observe(panel);
    window.addEventListener("resize", positionPanel);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", positionPanel);
    };
  }, [portalContainer, hidden, panelRef, screenX, screenY]);

  const exactSize = (
    outputOptions.providerOptions?.openai as { size?: string } | undefined
  )?.size;
  const automaticSize = exactSize
    ? exactSize === "auto"
    : resolution === "auto";
  if (!portalContainer || hidden) return null;

  return createPortal(
    <div
      ref={panelRef}
      style={{ left: screenX, top: screenY, transform: "translateX(-50%)" }}
      className="fixed z-[100] max-h-[calc(100vh-24px)] w-[450px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl border-[0.5px] border-border bg-card/95 p-2 shadow-card backdrop-blur-lg"
      onKeyDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <input
        ref={refInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        disabled={uploading}
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (!files) return;
          void uploadReferences(Array.from(files));
          e.target.value = "";
        }}
      />

      {/* Reference images sit above the prompt, matching the upload composer. */}
      <div className="mb-1 flex max-w-full items-center gap-2 overflow-x-auto px-1 py-1">
        {refImages.map((img) => (
          <div
            key={img.id}
            draggable={refImages.length > 1}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", img.id);
              dragAndDrop.handleDragStart(img.id);
            }}
            onDragOver={(event) => dragAndDrop.handleDragOver(event, img.id)}
            onDrop={(event) => {
              event.preventDefault();
              dragAndDrop.handleDrop(img.id);
            }}
            onDragEnd={dragAndDrop.handleDragEnd}
            className={`group relative h-16 w-16 shrink-0 ${refImages.length > 1 ? "cursor-move" : ""} ${dragAndDrop.draggedId === img.id ? "opacity-50" : ""}`}
          >
            <img
              src={img.dataUrl || undefined}
              alt="ref"
              draggable={false}
              className="h-full w-full rounded-xl border border-border object-cover"
            />
            {img.connectionId && (
              <span
                aria-label="来自画布连线"
                title="来自画布连线"
                className="absolute -left-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
              >
                <Link2 aria-hidden="true" className="h-3 w-3" />
              </span>
            )}
            <button
              type="button"
              disabled={!!img.connectionId && !onDeleteConnection}
              onClick={() => {
                if (img.connectionId) onDeleteConnection?.(img.connectionId);
                else
                  storeImages(
                    refImagesRef.current.filter((r) => r.id !== img.id),
                    true,
                  );
              }}
              aria-label="删除参考图"
              className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-background opacity-0 shadow-sm group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger
            ref={refButtonRef}
            disabled={uploading}
            aria-label="上传图片"
            title="上传图片"
            className="flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-muted/60 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ImageUp className="h-4 w-4" />
            <span>上传图片</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-40"
            positionerClassName="z-[110]"
            sideOffset={6}
            finalFocus={canvasPickerActive ? false : refButtonRef}
          >
            <DropdownMenuItem onClick={() => refInputRef.current?.click()}>
              <ImageUp />
              上传
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!onSelectFromCanvas}
              onClick={() => onSelectFromCanvas?.(elementId)}
            >
              <MousePointer2 />
              画布选择
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Prompt textarea */}
      <textarea
        ref={textareaRef}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (!uploading) void handleGenerate();
          }
        }}
        placeholder="今天我们要创作什么"
        disabled={loading}
        style={{ scrollbarWidth: "none" }}
        className="min-h-[74px] max-h-[140px] w-full resize-none border-none bg-transparent p-1 text-[14px] leading-[18px] text-foreground placeholder:text-muted-foreground focus:outline-none [&::-webkit-scrollbar]:hidden"
      />

      {uploading && (
        <output className="block px-2 py-1 text-xs text-muted-foreground">
          正在上传参考图…
        </output>
      )}
      {(uploadError || referenceError || error) && (
        <div className="mb-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {uploadError || referenceError || error}
        </div>
      )}

      <div className="mt-1 flex items-center justify-between gap-2">
        <Popover.Root>
          <Popover.Trigger
            aria-label="图像设置"
            className="flex h-8 min-w-0 items-center gap-1 rounded-lg px-2 text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="truncate">
              {getImageOutputSummary(currentModel, outputOptions, quality) ??
                `${choices.qualities.length ? `${QUALITIES.find((option) => option.value === quality)?.label ?? quality} · ` : ""}${resolution === "auto" ? "auto" : `${ratio === "custom" ? customRatio : (choices.ratios[ratio] ?? ratio)} · ${resolution.toUpperCase()}`}`}
            </span>
            <ChevronDown
              aria-hidden="true"
              className="h-3 w-3 shrink-0 text-muted-foreground"
            />
          </Popover.Trigger>
          <Popover.Portal container={portalContainer}>
            <Popover.Positioner
              side="top"
              align="start"
              sideOffset={10}
              className="z-[110]"
            >
              <Popover.Popup className="max-h-[min(600px,var(--available-height))] w-[304px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-card outline-none">
                <div className="mb-4 flex items-center justify-between">
                  <Popover.Title className="text-sm font-semibold">
                    图像设置
                  </Popover.Title>
                  <Popover.Close
                    aria-label="关闭图像设置"
                    className="rounded p-1 text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <X aria-hidden="true" className="h-3.5 w-3.5" />
                  </Popover.Close>
                </div>
                {currentModel?.optionsProvider !== "zhenzhen" &&
                  choices.qualities.length > 0 && (
                    <fieldset>
                      <legend className="mb-2 text-xs font-medium">质量</legend>
                      <div className="grid grid-cols-4 gap-2">
                        {QUALITIES.filter((option) =>
                          choices.qualities.includes(option.value),
                        ).map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            aria-pressed={quality === option.value}
                            onClick={() => handleQualityChange(option.value)}
                            className={`h-8 rounded-full border text-xs transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${quality === option.value ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  )}
                {currentModel?.supportsOutputFormat && (
                  <fieldset className="mt-5">
                    <legend className="mb-2 text-xs font-medium">
                      输出格式
                    </legend>
                    <div
                      className={`grid ${currentModel.supportsGifAnimation ? "grid-cols-4" : "grid-cols-3"} gap-1 rounded-lg bg-muted p-1`}
                    >
                      {choices.formats
                        .filter(
                          (format) =>
                            format !== "gif" ||
                            currentModel.supportsGifAnimation,
                        )
                        .map((format) => (
                          <button
                            key={format}
                            type="button"
                            aria-pressed={(outputFormat ?? "png") === format}
                            onClick={() => handleOutputFormatChange(format)}
                            className={`h-8 rounded-md text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${(outputFormat ?? "png") === format ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                          >
                            {format === "jpg"
                              ? "JPEG"
                              : format === "webp"
                                ? "WebP"
                                : format.toUpperCase()}
                          </button>
                        ))}
                    </div>
                  </fieldset>
                )}
                <ImageProviderSettings
                  model={currentModel}
                  value={outputOptions}
                  quality={quality}
                  onChange={handleOutputOptionsChange}
                />
                <div className="mt-5">
                  <p
                    className="mb-2 text-xs font-medium"
                    title="尺寸随比例联动，实际输出以模型结果为准"
                  >
                    尺寸
                  </p>
                  <div className="flex items-center gap-2" aria-live="polite">
                    <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-muted/60 px-3">
                      <span
                        aria-hidden="true"
                        className="text-xs text-muted-foreground"
                      >
                        W
                      </span>
                      <input
                        aria-label="宽度"
                        readOnly
                        value={
                          automaticSize ? "auto" : (dimensions?.width ?? "—")
                        }
                        className="h-9 w-full min-w-0 bg-transparent text-xs outline-none"
                      />
                    </label>
                    <Link2
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                    />
                    <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-muted/60 px-3">
                      <span
                        aria-hidden="true"
                        className="text-xs text-muted-foreground"
                      >
                        H
                      </span>
                      <input
                        aria-label="高度"
                        readOnly
                        value={
                          automaticSize ? "auto" : (dimensions?.height ?? "—")
                        }
                        className="h-9 w-full min-w-0 bg-transparent text-xs outline-none"
                      />
                    </label>
                  </div>
                </div>
                <fieldset className="mt-5">
                  <legend className="mb-2 text-xs font-medium">宽高比</legend>
                  <div className="grid grid-cols-4 gap-2">
                    {(currentModel?.optionsProvider === "zhenzhen" ||
                    currentModel?.optionsProvider === "gemini"
                      ? Object.entries(choices.ratios).map(
                          ([key, value]): [string, string, string] => [
                            key,
                            resolution,
                            value,
                          ],
                        )
                      : SIZE_PRESETS.filter(
                          ([presetRatio, presetResolution]) =>
                            presetRatio in choices.ratios &&
                            choices.resolutions.includes(presetResolution),
                        )
                    )
                      .filter(([, value]) =>
                        choices.resolutions.includes(value),
                      )
                      .map(([presetRatio, presetResolution, label]) => {
                        const selected =
                          resolution === presetResolution &&
                          (resolution === "auto" || ratio === presetRatio);
                        const [w = 1, h = 1] = (
                          choices.ratios[presetRatio] ?? presetRatio
                        )
                          .split(":")
                          .map(Number);
                        return (
                          <button
                            key={label}
                            type="button"
                            aria-pressed={selected}
                            onClick={() =>
                              handleAspectRatioChange(
                                presetRatio,
                                presetResolution,
                              )
                            }
                            className={`flex h-[70px] flex-col items-center justify-center gap-2 rounded-xl border text-[11px] transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${selected ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
                          >
                            {presetResolution !== "auto" && (
                              <span
                                aria-hidden="true"
                                className="rounded-[3px] border-[1.5px] border-current"
                                style={{
                                  width: 16 * Math.min(w / h, 1),
                                  height: 16 * Math.min(h / w, 1),
                                }}
                              />
                            )}
                            {label}
                          </button>
                        );
                      })}
                  </div>
                </fieldset>
                <details
                  className="mt-3 text-xs text-muted-foreground"
                  open={ratio === "custom" || undefined}
                >
                  <summary className="w-fit cursor-pointer rounded py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                    自定义比例
                  </summary>
                  <div className="mt-2 flex gap-2">
                    <Input
                      aria-label="自定义宽高比"
                      aria-invalid={!!sizeError}
                      value={customRatio}
                      onChange={(event) =>
                        handleCustomRatioChange(event.target.value)
                      }
                      placeholder="16:9 或 1.78"
                      className="h-8 min-w-0 flex-1 text-xs"
                    />
                    <select
                      aria-label="分辨率"
                      value={resolution}
                      onChange={(event) =>
                        handleResolutionChange(event.target.value)
                      }
                      className="h-8 rounded-md border border-border bg-popover px-2 text-xs text-foreground"
                    >
                      {choices.resolutions.map((value) => (
                        <option key={value} value={value}>
                          {value === "auto" ? "auto" : value.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </div>
                </details>
                {sizeError && (
                  <p role="alert" className="mt-2 text-xs text-destructive">
                    {sizeError}
                  </p>
                )}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>

        <div className="flex min-w-0 items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="选择图像模型"
              className="flex h-8 min-w-0 items-center gap-1.5 rounded-lg px-2 text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              {currentModel?.iconUrl && (
                <img
                  src={currentModel.iconUrl}
                  alt=""
                  className="h-3.5 w-3.5 shrink-0 rounded-full"
                />
              )}
              <span className="truncate">
                {currentModel?.displayName ??
                  model.split(":").pop()?.split("/").pop()}
              </span>
              <ChevronDown
                aria-hidden="true"
                className="h-3 w-3 shrink-0 text-muted-foreground"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="top"
              align="end"
              sideOffset={8}
              positionerClassName="z-[110]"
              className="w-[260px] max-w-[calc(100vw-24px)]"
            >
              {models.map((m) => (
                <DropdownMenuItem
                  key={m.id}
                  onClick={() => handleModelChange(m.id)}
                  className="text-xs"
                >
                  {m.iconUrl && (
                    <img
                      src={m.iconUrl}
                      alt=""
                      className="h-3.5 w-3.5 rounded-full"
                    />
                  )}
                  <span className="flex-1">{m.displayName}</span>
                  {m.id === model && (
                    <Check aria-hidden="true" className="h-3 w-3" />
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {/* Generate button */}
          <button
            type="button"
            aria-label="生成图片"
            onClick={() => void handleGenerate()}
            disabled={!prompt.trim() || !!sizeError || loading || uploading}
            className="flex h-8 min-w-12 items-center justify-center gap-1 rounded-full bg-primary p-2 text-primary-foreground transition-colors hover:bg-primary/80 hover:accent-glow disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
          >
            {loading ? (
              <div className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-white/30 border-t-white" />
            ) : (
              <svg
                aria-hidden="true"
                className="h-3.5 w-[9.3px] shrink-0"
                viewBox="0 0 8 10"
                fill="currentColor"
              >
                <path d="M6.9 4.36H5.385V.76c0-.84-.447-1.01-.991-.38L4 .835.677 4.685c-.457.525-.265.955.422.955h1.517v3.6c0 .84.446 1.01.991.38L4 9.165l3.323-3.85c.456-.525.265-.955-.422-.955" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>,
    portalContainer,
  );
}
