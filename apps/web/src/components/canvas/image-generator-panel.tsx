"use client";

import {
  type ElementConnection,
  filterCanvasConnections,
  getCanvasConnections,
} from "@loomic/shared";
import { ImageUp, Link2, MousePointer2, X } from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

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

const ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4"] as const;
const QUALITIES = [
  { value: "standard", label: "1K" },
  { value: "hd", label: "2K" },
  { value: "ultra", label: "4K" },
] as const;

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

  if (!portalContainer || hidden) return null;

  return createPortal(
    <div
      ref={panelRef}
      style={{ left: screenX, top: screenY, transform: "translateX(-50%)" }}
      className="fixed z-[100] w-[450px] rounded-xl border-[0.5px] border-border bg-card/95 p-2 shadow-card backdrop-blur-lg"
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

      {/* Bottom toolbar */}
      <div className="mt-1 flex items-center justify-between">
        {/* Left: model */}
        <div className="flex items-center">
          {/* Model selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowModelDropdown((v) => !v)}
              className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted"
            >
              {currentModel?.iconUrl && (
                <img
                  src={currentModel.iconUrl}
                  alt=""
                  className="h-3.5 w-3.5 rounded-full"
                />
              )}
              <span className="text-foreground">
                {currentModel?.displayName ??
                  model.split(":").pop()?.split("/").pop()}
              </span>
              <svg
                aria-hidden="true"
                className="h-3 w-3 text-muted-foreground"
                viewBox="0 0 12 24"
                fill="currentColor"
              >
                <path d="M8.546 10.33a.4.4 0 0 1 .566 0l.424.424a.4.4 0 0 1 0 .566l-3.041 3.041a.7.7 0 0 1-.99 0l-3.04-3.04a.4.4 0 0 1 0-.567l.423-.424a.4.4 0 0 1 .567 0L6 12.876z" />
              </svg>
            </button>
            {showModelDropdown && (
              <div className="absolute bottom-full left-0 z-50 mb-1 max-h-[280px] w-[260px] overflow-y-auto rounded-xl border-[0.5px] border-border bg-card py-1 shadow-card">
                {models.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleModelChange(m.id)}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-muted ${m.id === model ? "bg-muted" : ""}`}
                  >
                    {m.iconUrl && (
                      <img
                        src={m.iconUrl}
                        alt=""
                        className="h-3.5 w-3.5 rounded-full"
                      />
                    )}
                    <span className="flex-1 text-foreground">
                      {m.displayName}
                    </span>

                    {m.id === model && (
                      <svg
                        aria-hidden="true"
                        className="h-3 w-3 text-foreground"
                        viewBox="0 0 14 14"
                        fill="currentColor"
                      >
                        <path
                          fillRule="evenodd"
                          d="M12.08 3.087a.583.583 0 0 1 0 .825L5.661 10.33a.583.583 0 0 1-.824 0L1.92 7.412a.583.583 0 0 1 .825-.825L5.25 9.092l6.004-6.005a.583.583 0 0 1 .825 0"
                          clipRule="evenodd"
                        />
                      </svg>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: quality + ratio + generate */}
        <div className="flex items-center gap-1">
          {/* Quality (1K/2K/4K) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowQualityDropdown((v) => !v)}
              className="flex h-8 items-center gap-0.5 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted"
            >
              <span className="text-foreground">
                {QUALITIES.find((q) => q.value === quality)?.label ?? "2K"}
              </span>
              <svg
                aria-hidden="true"
                className="h-3 w-3 text-muted-foreground"
                viewBox="0 0 12 24"
                fill="currentColor"
              >
                <path d="M8.546 10.33a.4.4 0 0 1 .566 0l.424.424a.4.4 0 0 1 0 .566l-3.041 3.041a.7.7 0 0 1-.99 0l-3.04-3.04a.4.4 0 0 1 0-.567l.423-.424a.4.4 0 0 1 .567 0L6 12.876z" />
              </svg>
            </button>
            {showQualityDropdown && (
              <div className="absolute bottom-full right-0 z-50 mb-1 rounded-lg border-[0.5px] border-border bg-card py-1 shadow-card">
                {QUALITIES.map((q) => (
                  <button
                    key={q.value}
                    type="button"
                    onClick={() => handleQualityChange(q.value)}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-xs transition-colors hover:bg-muted ${q.value === quality ? "bg-muted text-foreground" : "text-muted-foreground"}`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Aspect ratio */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowRatioDropdown((v) => !v)}
              className="flex h-8 items-center gap-0.5 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted"
            >
              <span className="text-foreground">{aspectRatio}</span>
              <svg
                aria-hidden="true"
                className="h-3 w-3 text-muted-foreground"
                viewBox="0 0 12 24"
                fill="currentColor"
              >
                <path d="M8.546 10.33a.4.4 0 0 1 .566 0l.424.424a.4.4 0 0 1 0 .566l-3.041 3.041a.7.7 0 0 1-.99 0l-3.04-3.04a.4.4 0 0 1 0-.567l.423-.424a.4.4 0 0 1 .567 0L6 12.876z" />
              </svg>
            </button>
            {showRatioDropdown && (
              <div className="absolute bottom-full right-0 z-50 mb-1 rounded-lg border-[0.5px] border-border bg-card py-1 shadow-card">
                {ASPECT_RATIOS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleAspectRatioChange(r)}
                    className={`flex w-full items-center px-3 py-1.5 text-xs transition-colors hover:bg-muted ${r === aspectRatio ? "bg-muted text-foreground" : "text-muted-foreground"}`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Generate button */}
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={!prompt.trim() || loading || uploading}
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
