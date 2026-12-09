"use client";

import {
  CompareSlider,
  CompareSliderAfter,
  CompareSliderBefore,
  CompareSliderHandle,
  CompareSliderLabel,
  isCompareHandleHit,
} from "@/components/ui/motif/compare-slider";
import { imageDownloadFilename } from "@/lib/image-download-filename";
import { assetDownloadUrl } from "@/lib/local-media-url";
import {
  ArrowLeftRight,
  Download,
  ScanSearch,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ImageLightbox, pixelInspectionScale } from "./image-lightbox-viewer";

export type CompareImage = {
  assetId: string;
  src: string;
  label: string;
  mimeType?: string | undefined;
};

export type ImageComparePair = { before: CompareImage; after: CompareImage };

type ImageLoad = { width: number; height: number } | "failed" | undefined;
type Pan = { x: number; y: number };
type FrameSize = { width: number; height: number };

const centered = { x: 0, y: 0 };
const zoomStep = 1.25;

function clampComparePan(
  pan: Pan,
  scale: number,
  { width, height }: FrameSize,
) {
  if (scale <= 1) return centered;
  const maxX = ((scale - 1) * width) / 2;
  const maxY = ((scale - 1) * height) / 2;
  return {
    x: Math.max(-maxX, Math.min(maxX, pan.x)),
    y: Math.max(-maxY, Math.min(maxY, pan.y)),
  };
}

function zoomCompareAt(
  currentScale: number,
  currentPan: Pan,
  nextScale: number,
  anchor: Pan,
  frame: FrameSize,
) {
  const ratio = nextScale / currentScale;
  return clampComparePan(
    {
      x: anchor.x - (anchor.x - currentPan.x) * ratio,
      y: anchor.y - (anchor.y - currentPan.y) * ratio,
    },
    nextScale,
    frame,
  );
}

function useCompareView(before: ImageLoad, after: ImageLoad) {
  const frameRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<(Pan & { id: number }) | null>(null);
  const pressedHandle = useRef(false);
  const [panning, setPanning] = useState(false);
  const [frame, setFrame] = useState({ width: 0, height: 0, dpr: 1 });
  const [{ scale, pan }, setView] = useState({ scale: 1, pan: centered });

  const pixelScale = Math.max(
    1,
    ...[before, after].map((image) =>
      image && image !== "failed"
        ? pixelInspectionScale(
            image.width,
            Math.min(frame.width, (frame.height * image.width) / image.height),
            frame.dpr,
          )
        : 1,
    ),
  );
  const maxScale = Math.max(8, pixelScale);

  useLayoutEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      const dpr = window.devicePixelRatio;
      setFrame((current) =>
        current.width === width &&
        current.height === height &&
        current.dpr === dpr
          ? current
          : { width, height, dpr },
      );
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  useLayoutEffect(() => {
    setView((current) => {
      const nextScale = Math.min(current.scale, maxScale);
      const nextPan = zoomCompareAt(
        current.scale,
        current.pan,
        nextScale,
        centered,
        frame,
      );
      return nextScale === current.scale &&
        nextPan.x === current.pan.x &&
        nextPan.y === current.pan.y
        ? current
        : { scale: nextScale, pan: nextPan };
    });
  }, [frame, maxScale]);

  const zoom = useCallback(
    (target: number | ((scale: number) => number), point?: Pan) => {
      const rect = frameRef.current?.getBoundingClientRect();
      if (!rect) return;
      const anchor = point
        ? {
            x: point.x - rect.left - rect.width / 2,
            y: point.y - rect.top - rect.height / 2,
          }
        : centered;
      setView((current) => {
        const next =
          typeof target === "number" ? target : target(current.scale);
        const nextScale = Math.max(1, Math.min(maxScale, next));
        if (nextScale === current.scale) return current;
        return {
          scale: nextScale,
          pan: zoomCompareAt(
            current.scale,
            current.pan,
            nextScale,
            anchor,
            rect,
          ),
        };
      });
    },
    [maxScale],
  );

  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? element.clientHeight
            : 1;
      const factor = Math.exp(
        -event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.002),
      );
      zoom((current) => current * factor, {
        x: event.clientX,
        y: event.clientY,
      });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [zoom]);

  const startPan = (event: PointerEvent<HTMLDivElement>) => {
    pressedHandle.current = isCompareHandleHit(event.target);
    if (pointer.current) {
      event.preventDefault();
      return;
    }
    if (event.currentTarget.dataset.dragging) return;
    if (
      event.button !== 1 &&
      (event.button !== 0 || scale <= 1 || pressedHandle.current)
    )
      return;
    event.preventDefault();
    event.currentTarget
      .querySelector<HTMLElement>('[data-slot="compare-slider-handle"]')
      ?.focus({ preventScroll: true });
    pointer.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    setPanning(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const movePan = (event: PointerEvent<HTMLDivElement>) => {
    const previous = pointer.current;
    if (!previous || previous.id !== event.pointerId) return;
    const point = { id: event.pointerId, x: event.clientX, y: event.clientY };
    pointer.current = point;
    const rect = event.currentTarget.getBoundingClientRect();
    setView((current) => ({
      ...current,
      pan: clampComparePan(
        {
          x: current.pan.x + point.x - previous.x,
          y: current.pan.y + point.y - previous.y,
        },
        current.scale,
        rect,
      ),
    }));
  };
  const endPan = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointer.current || pointer.current.id !== event.pointerId) return;
    pointer.current = null;
    setPanning(false);
  };

  return {
    scale,
    pan,
    pixelScale,
    maxScale,
    zoom,
    frameProps: {
      ref: frameRef,
      dragMode: scale > 1 ? ("handle-only" as const) : ("anywhere" as const),
      className: panning
        ? "touch-none cursor-grabbing"
        : scale > 1
          ? "touch-none cursor-grab"
          : "",
      onPointerDown: startPan,
      onPointerMove: movePan,
      onPointerUp: endPan,
      onPointerCancel: endPan,
      onLostPointerCapture: endPan,
      onPointerLeave: (event: PointerEvent<HTMLDivElement>) => {
        if (!event.currentTarget.hasPointerCapture?.(event.pointerId))
          endPan(event);
      },
      onDoubleClick: (event: MouseEvent<HTMLDivElement>) => {
        // Captured clicks can target the frame even when the press hit the handle.
        if (pressedHandle.current || isCompareHandleHit(event.target)) return;
        zoom(
          (current) =>
            current <= 1.01 ? Math.max(2, Math.min(pixelScale, 2.5)) : 1,
          { x: event.clientX, y: event.clientY },
        );
      },
    },
  };
}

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

  const { scale, pan, pixelScale, maxScale, zoom, frameProps } = useCompareView(
    load[before.src],
    load[after.src],
  );

  useLayoutEffect(() => {
    if (inspected) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog?.open) return;
      const unmodified = !event.metaKey && !event.ctrlKey && !event.altKey;
      const key = event.key.toLowerCase();
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (unmodified && key === "s") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) setSwapped((value) => !value);
      } else if (
        unmodified &&
        (key === "+" || key === "=" || key === "-" || key === "0")
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        zoom(
          key === "0"
            ? 1
            : (current) =>
                key === "-" ? current / zoomStep : current * zoomStep,
        );
      } else if (
        !(event.target instanceof Node && dialog.contains(event.target))
      ) {
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [inspected, onClose, zoom]);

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
        <div
          className="h-full w-full will-change-transform"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
            transformOrigin: "center center",
          }}
        >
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
        </div>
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
              {...frameProps}
              className={`pointer-events-auto min-h-40 min-w-40 ring-1 ring-white/20 ${frameProps.className}`}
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
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                className={toolClass}
                aria-label="缩小对比视图"
                title="缩小 (-)"
                disabled={scale <= 1}
                onClick={() => zoom((current) => current / zoomStep)}
              >
                <ZoomOut size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`${toolClass} tabular-nums`}
                aria-label="重置对比缩放"
                title="重置缩放 (0)"
                onClick={() => zoom(1)}
              >
                {Math.round(scale * 100)}%
              </button>
              <button
                type="button"
                className={toolClass}
                aria-label="放大对比视图"
                title="放大 (+)"
                disabled={scale >= maxScale}
                onClick={() => zoom((current) => current * zoomStep)}
              >
                <ZoomIn size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={toolClass}
                aria-label="1:1 原始像素对比"
                title="1:1 原始像素"
                onClick={() => zoom(pixelScale > 1 ? pixelScale : 2)}
              >
                1:1
              </button>
            </div>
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
