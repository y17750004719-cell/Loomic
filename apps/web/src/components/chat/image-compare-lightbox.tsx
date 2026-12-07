"use client";

import {
  CompareSlider,
  CompareSliderAfter,
  CompareSliderBefore,
  CompareSliderHandle,
  CompareSliderLabel,
} from "@/components/ui/motif/compare-slider";
import { imageDownloadFilename } from "@/lib/image-download-filename";
import { assetDownloadUrl } from "@/lib/local-media-url";
import { ArrowLeftRight, Download, ScanSearch, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImageLightbox } from "./image-lightbox-viewer";

export type CompareImage = {
  assetId: string;
  src: string;
  label: string;
  mimeType?: string | undefined;
};

export type ImageComparePair = { before: CompareImage; after: CompareImage };

type ImageLoad = { width: number; height: number } | "failed" | undefined;

const toolClass =
  "inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-white text-xs whitespace-nowrap hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50";

const dimensionText = (image: ImageLoad) =>
  image && image !== "failed" ? `${image.width}×${image.height}` : undefined;

export function ImageCompareLightbox({
  before,
  after,
  onClose,
}: ImageComparePair & { onClose: () => void }) {
  const [position, setPosition] = useState(0.5);
  const [swapped, setSwapped] = useState(false);
  const [load, setLoad] = useState<Record<string, ImageLoad>>({});
  const [inspected, setInspected] = useState<CompareImage>();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const inspectTrigger = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    closeRef.current?.focus();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);

  useLayoutEffect(() => {
    if (!inspected) inspectTrigger.current?.focus();
  }, [inspected]);

  useLayoutEffect(() => {
    if (inspected) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog?.open) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (
        event.key.toLowerCase() === "s" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) setSwapped((value) => !value);
      } else if (
        !(event.target instanceof Node && dialog.contains(event.target))
      ) {
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [inspected, onClose]);

  const [left, right] = swapped ? [after, before] : [before, after];
  const base = [load[before.src], load[after.src]].find(
    (image) => image && image !== "failed",
  );
  const rawRatio = base && base !== "failed" ? base.width / base.height : 1;
  const ratio = Math.min(4, Math.max(0.25, rawRatio));
  const leftSize = dimensionText(load[left.src]);
  const rightSize = dimensionText(load[right.src]);

  const renderImage = (image: CompareImage) => (
    <>
      {load[image.src] === "failed" ? (
        <div className="grid h-full grid-cols-2 items-center text-center text-sm text-white">
          <output className="group-data-[side=after]/layer:col-start-2">
            图片加载失败
          </output>
        </div>
      ) : (
        <img
          src={image.src}
          alt={image.label}
          draggable={false}
          className="h-full w-full object-contain"
          onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
            if (naturalWidth > 0 && naturalHeight > 0)
              setLoad((current) => ({
                ...current,
                [image.src]: { width: naturalWidth, height: naturalHeight },
              }));
          }}
          onError={() =>
            setLoad((current) => ({ ...current, [image.src]: "failed" }))
          }
        />
      )}
      <CompareSliderLabel title={image.label}>{image.label}</CompareSliderLabel>
    </>
  );

  return createPortal(
    <>
      <dialog
        ref={dialogRef}
        tabIndex={-1}
        aria-modal="true"
        aria-label="图片对比查看器"
        className="fixed inset-0 z-[2000] m-0 h-full max-h-none w-full max-w-none overflow-hidden border-0 bg-black/80 p-0 text-white backdrop-blur-sm"
        onCancel={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!inspected) onClose();
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label="点击遮罩关闭"
          className="absolute inset-0 cursor-default bg-transparent"
          onClick={onClose}
        />
        <div className="pointer-events-none relative flex h-full flex-col gap-2 px-3 py-3 sm:gap-3 sm:py-4">
          <header className="flex shrink-0 items-start justify-center px-10 text-center">
            <div className="min-w-0">
              <h2 className="flex min-w-0 items-center justify-center gap-2 text-sm font-medium">
                <span className="truncate" title={left.label}>
                  {left.label}
                </span>
                <span className="shrink-0 text-white/65">vs</span>
                <span className="truncate" title={right.label}>
                  {right.label}
                </span>
              </h2>
              {leftSize && rightSize && leftSize !== rightSize && (
                <p className="mt-0.5 text-white/70 text-xs tabular-nums">
                  {leftSize} → {rightSize}
                </p>
              )}
            </div>
            <button
              ref={closeRef}
              type="button"
              aria-label="关闭对比查看器"
              title="关闭 (Esc)"
              onClick={onClose}
              className="pointer-events-auto absolute top-3 right-4 grid size-9 place-items-center rounded-full bg-black/50 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <div
            className="grid min-h-0 flex-1 place-items-center"
            style={{ containerType: "size" }}
          >
            <CompareSlider
              className="pointer-events-auto min-h-40 min-w-40 ring-1 ring-white/20"
              style={{
                width: `min(90vw, 1280px, 100cqw, calc(min(76vh, 860px, 100cqh) * ${ratio}))`,
                aspectRatio: ratio,
              }}
              position={position}
              onPositionChange={setPosition}
            >
              <CompareSliderAfter>{renderImage(right)}</CompareSliderAfter>
              <CompareSliderBefore>{renderImage(left)}</CompareSliderBefore>
              <CompareSliderHandle />
            </CompareSlider>
          </div>
          <div
            role="toolbar"
            aria-label="图片对比工具"
            className="pointer-events-auto mx-auto flex max-w-full shrink-0 flex-wrap justify-center gap-0.5 rounded-2xl border border-white/15 bg-black/60 p-1 backdrop-blur-md"
          >
            <button
              type="button"
              className={toolClass}
              title="左右互换 (S)"
              aria-keyshortcuts="S"
              onClick={() => setSwapped((value) => !value)}
            >
              <ArrowLeftRight size={14} aria-hidden="true" /> 左右互换
            </button>
            <button
              type="button"
              className={toolClass}
              onClick={() => setPosition(0.5)}
            >
              重置 50%
            </button>
            {(
              [
                ["左图", left],
                ["右图", right],
              ] as const
            ).map(([side, image]) => (
              <div key={side} className="flex items-center gap-0.5">
                <button
                  type="button"
                  className={toolClass}
                  disabled={load[image.src] === "failed"}
                  onClick={(event) => {
                    inspectTrigger.current = event.currentTarget;
                    setInspected(image);
                  }}
                >
                  <ScanSearch size={14} aria-hidden="true" /> 查看{side}
                </button>
                <a
                  className={toolClass}
                  href={assetDownloadUrl(image.assetId)}
                  download={imageDownloadFilename(
                    image.label,
                    image.mimeType ?? "image/png",
                  )}
                >
                  <Download size={14} aria-hidden="true" /> 下载{side}
                </a>
              </div>
            ))}
          </div>
        </div>
      </dialog>
      {inspected && (
        <ImageLightbox
          src={inspected.src}
          alt={inspected.label}
          onClose={() => setInspected(undefined)}
          pixelInspection
        />
      )}
    </>,
    document.body,
  );
}
