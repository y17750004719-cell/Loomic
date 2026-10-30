"use client";

import type { ElementConnection } from "@loomic/shared";
import { ImageUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  createGeneratorId,
  useImageGeneratorPanel,
} from "../../hooks/use-image-generator-panel";
import {
  fetchAsDataURL,
  getConnectedImageInputs,
} from "../../lib/canvas-elements";
import type { ImageGeneratorData } from "../../lib/canvas-image-generator";
import type { ExcalidrawApi } from "../../lib/excalidraw-types";

type ImageGeneratorPanelProps = {
  elementId: string;
  elementBounds: { x: number; y: number; width: number; height: number };
  data: ImageGeneratorData;
  excalidrawApi: ExcalidrawApi;
  accessToken: string;
  hidden?: boolean;
  canvasScrollZoom: { scrollX: number; scrollY: number; zoom: number };
  connections?: readonly ElementConnection[];
  onClose: () => void;
};

const ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4"] as const;
const QUALITIES = [
  { value: "standard", label: "1K" },
  { value: "hd", label: "2K" },
  { value: "ultra", label: "4K" },
] as const;

export function ImageGeneratorPanel({
  elementId,
  elementBounds,
  data,
  excalidrawApi,
  accessToken,
  hidden = false,
  canvasScrollZoom,
  connections,
  onClose,
}: ImageGeneratorPanelProps) {
  const [refImages, setRefImages] = useState<
    Array<{
      id: string;
      dataUrl: string;
      isFromConnection?: boolean;
    }>
  >([]);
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
    additionalInputImages: refImages
      .filter((image) => !image.isFromConnection)
      .map((image) => image.dataUrl),
    excalidrawApi,
    accessToken,
    canvasScrollZoom,
    connections,
    onClose,
  });
  const refInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;

    setRefImages((prev) => prev.filter((image) => !image.isFromConnection));

    let connectedUrls: string[];
    try {
      connectedUrls = getConnectedImageInputs(
        excalidrawApi,
        elementId,
        connections,
      );
    } catch (error) {
      console.warn("[image-gen] Failed to resolve connected inputs:", error);
      return () => {
        cancelled = true;
      };
    }

    if (connectedUrls.length === 0) {
      return () => {
        cancelled = true;
      };
    }

    void Promise.all(
      connectedUrls.map((url) =>
        url.startsWith("data:") ? Promise.resolve(url) : fetchAsDataURL(url),
      ),
    )
      .then((dataUrls) => {
        if (cancelled) return;
        setRefImages((prev) => [
          ...prev.filter((image) => !image.isFromConnection),
          ...dataUrls.map((dataUrl) => ({
            id: createGeneratorId(),
            dataUrl,
            isFromConnection: true,
          })),
        ]);
      })
      .catch((error) => {
        if (!cancelled)
          console.warn("[image-gen] Failed to load connected inputs:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [connections, elementId, excalidrawApi]);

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
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (!files) return;
          for (const file of Array.from(files)) {
            const reader = new FileReader();
            reader.onload = () => {
              setRefImages((prev) => [
                ...prev,
                {
                  id: createGeneratorId(),
                  dataUrl: reader.result as string,
                },
              ]);
            };
            reader.readAsDataURL(file);
          }
          e.target.value = "";
        }}
      />

      {/* Reference images sit above the prompt, matching the upload composer. */}
      <div className="mb-1 flex max-w-full items-center gap-2 overflow-x-auto px-1 py-1">
        {refImages.map((img) => (
          <div key={img.id} className="group relative h-16 w-16 shrink-0">
            <img
              src={img.dataUrl}
              alt="ref"
              className="h-full w-full rounded-xl border border-border object-cover"
            />
            {!img.isFromConnection && (
              <button
                type="button"
                onClick={() =>
                  setRefImages((prev) => prev.filter((r) => r.id !== img.id))
                }
                aria-label="删除参考图"
                className="absolute -right-1.5 -top-1.5 hidden h-5 w-5 items-center justify-center rounded-full bg-foreground text-background shadow-sm group-hover:flex"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() => refInputRef.current?.click()}
          aria-label="添加参考图"
          title="添加参考图"
          className="flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-muted/60 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ImageUp className="h-4 w-4" />
          <span>参考图</span>
        </button>
      </div>

      {/* Prompt textarea */}
      <textarea
        ref={textareaRef}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void handleGenerate();
          }
        }}
        placeholder="今天我们要创作什么"
        disabled={loading}
        style={{ scrollbarWidth: "none" }}
        className="min-h-[74px] max-h-[140px] w-full resize-none border-none bg-transparent p-1 text-[14px] leading-[18px] text-foreground placeholder:text-muted-foreground focus:outline-none [&::-webkit-scrollbar]:hidden"
      />

      {error && (
        <div className="mb-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {error}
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
            disabled={!prompt.trim() || loading}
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
