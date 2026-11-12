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
import { useImageGeneratorReferences } from "../../hooks/use-image-generator-references";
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
import { GeneratorComposer } from "./generator-composer";
import { ImageGeneratorControls } from "./image-generator-controls";

export type ImageGeneratorPanelProps = {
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
  const {
    refImages,
    refImagesRef,
    storeImages,
    uploading,
    uploadError,
    referenceError,
    uploadReferences,
  } = useImageGeneratorReferences({
    elementId,
    data,
    excalidrawApi,
    accessToken,
    projectId,
    canvasId,
    ...(connections ? { connections } : {}),
  });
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
    <GeneratorComposer
      panelRef={panelRef}
      textareaRef={textareaRef}
      position={{ x: screenX, y: screenY }}
      prompt={prompt}
      onPromptChange={setPrompt}
      onGenerate={() => void handleGenerate()}
      loading={loading}
      uploading={uploading}
      references={
        <>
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
                onDragOver={(event) =>
                  dragAndDrop.handleDragOver(event, img.id)
                }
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
                    if (img.connectionId)
                      onDeleteConnection?.(img.connectionId);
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
        </>
      }
      notice={
        <>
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
        </>
      }
    >
      <ImageGeneratorControls
        model={model}
        ratio={ratio}
        resolution={resolution}
        customRatio={customRatio}
        sizeError={sizeError}
        dimensions={dimensions}
        quality={quality}
        outputFormat={outputFormat}
        outputOptions={outputOptions}
        loading={loading}
        prompt={prompt}
        models={models}
        currentModel={currentModel}
        choices={choices}
        handleAspectRatioChange={handleAspectRatioChange}
        handleCustomRatioChange={handleCustomRatioChange}
        handleResolutionChange={handleResolutionChange}
        handleQualityChange={handleQualityChange}
        handleOutputFormatChange={handleOutputFormatChange}
        handleOutputOptionsChange={handleOutputOptionsChange}
        handleModelChange={handleModelChange}
        uploading={uploading}
        handleGenerate={handleGenerate}
        portalContainer={portalContainer}
      />
    </GeneratorComposer>,
    portalContainer,
  );
}
