"use client";

import { cn } from "@/lib/utils";
import { ChevronsLeftRight } from "lucide-react";
import {
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent,
  createContext,
  useContext,
  useRef,
  useState,
} from "react";

type DragMode = "anywhere" | "handle-only";

const CompareContext = createContext<{
  position: number;
  setPosition: (position: number) => void;
  dragMode: DragMode;
} | null>(null);

export function isCompareHandleHit(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest('[data-slot="compare-slider-handle-hit"]') !== null
  );
}

export function useCompare() {
  const state = useContext(CompareContext);
  if (!state) throw new Error("CompareSlider parts require a CompareSlider.");
  return state;
}

const clamp = (value: number) =>
  Number.isNaN(value) ? 0.5 : Math.min(1, Math.max(0, value));

const checkerboard =
  "repeating-conic-gradient(#252527 0 25%, #1c1c1e 0 50%) 0 0 / 16px 16px";

export function CompareSlider({
  children,
  className,
  style,
  defaultPosition = 0.5,
  position: controlledPosition,
  dragMode = "anywhere",
  onPositionChange,
  ...props
}: ComponentProps<"div"> & {
  defaultPosition?: number;
  position?: number;
  dragMode?: DragMode;
  onPositionChange?: (position: number) => void;
}) {
  const [uncontrolledPosition, setUncontrolledPosition] = useState(() =>
    clamp(defaultPosition),
  );
  const activePointer = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const position = clamp(controlledPosition ?? uncontrolledPosition);
  const setPosition = (next: number) => {
    const value = clamp(next);
    if (controlledPosition === undefined) setUncontrolledPosition(value);
    onPositionChange?.(value);
  };
  const moveTo = (event: PointerEvent<HTMLDivElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (width > 0) setPosition((event.clientX - left) / width);
  };
  const stopDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointer.current !== event.pointerId) return;
    activePointer.current = null;
    setDragging(false);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The browser may have already released this pointer.
    }
  };

  return (
    <CompareContext.Provider value={{ position, setPosition, dragMode }}>
      <div
        {...props}
        data-slot="compare-slider"
        data-dragging={dragging || undefined}
        className={cn(
          "relative isolate aspect-video w-full touch-pan-y select-none overflow-hidden rounded-lg",
          dragging ? "cursor-grabbing" : "cursor-ew-resize",
          className,
        )}
        style={{ background: checkerboard, ...style }}
        onPointerDown={(event) => {
          props.onPointerDown?.(event);
          if (
            event.defaultPrevented ||
            event.button !== 0 ||
            activePointer.current !== null ||
            (dragMode === "handle-only" && !isCompareHandleHit(event.target))
          )
            return;
          const handle = event.currentTarget.querySelector<HTMLElement>(
            '[data-slot="compare-slider-handle"]',
          );
          if (handle) {
            // The pointer's default mouse action would move focus off the handle.
            event.preventDefault();
            handle.focus({ preventScroll: true });
          }
          activePointer.current = event.pointerId;
          setDragging(true);
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // Pointer movement within the frame still works without capture.
          }
          moveTo(event);
        }}
        onDragStart={(event) => {
          props.onDragStart?.(event);
          event.preventDefault();
        }}
        onPointerMove={(event) => {
          props.onPointerMove?.(event);
          if (
            !event.defaultPrevented &&
            activePointer.current === event.pointerId
          )
            moveTo(event);
        }}
        onPointerUp={(event) => {
          props.onPointerUp?.(event);
          stopDrag(event);
        }}
        onPointerLeave={(event) => {
          props.onPointerLeave?.(event);
          if (!event.currentTarget.hasPointerCapture?.(event.pointerId))
            stopDrag(event);
        }}
        onPointerCancel={(event) => {
          props.onPointerCancel?.(event);
          stopDrag(event);
        }}
        onLostPointerCapture={(event) => {
          props.onLostPointerCapture?.(event);
          stopDrag(event);
        }}
      >
        {children}
      </div>
    </CompareContext.Provider>
  );
}

export function CompareSliderBefore({
  className,
  style,
  ...props
}: ComponentProps<"div">) {
  const { position } = useCompare();
  return (
    <div
      {...props}
      data-slot="compare-slider-before"
      data-side="before"
      className={cn("group/layer absolute inset-0 z-10", className)}
      style={{ ...style, clipPath: `inset(0 ${100 - position * 100}% 0 0)` }}
    />
  );
}

export function CompareSliderAfter({
  className,
  style,
  ...props
}: ComponentProps<"div">) {
  const { position } = useCompare();
  // Clip both layers so transparent pixels always show the checkerboard.
  return (
    <div
      {...props}
      data-slot="compare-slider-after"
      data-side="after"
      className={cn("group/layer absolute inset-0", className)}
      style={{ ...style, clipPath: `inset(0 0 0 ${position * 100}%)` }}
    />
  );
}

export function CompareSliderLabel({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      {...props}
      data-slot="compare-slider-label"
      className={cn(
        "absolute top-3 max-w-[calc(100%-24px)] truncate rounded-full bg-black/75 px-2.5 py-1 font-medium text-white text-xs group-data-[side=after]/layer:right-3 group-data-[side=before]/layer:left-3",
        className,
      )}
    />
  );
}

export function CompareSliderHandle({
  className,
  label = "图片对比分割线",
  formatValueText = (percent) => `前图占比 ${percent}%`,
  onKeyDown,
  style,
  ...props
}: ComponentProps<"div"> & {
  label?: string;
  formatValueText?: (percent: number) => string;
}) {
  const { position, setPosition, dragMode } = useCompare();
  const hitClass =
    dragMode === "handle-only"
      ? "pointer-events-auto cursor-ew-resize"
      : "pointer-events-none";
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    const step = event.shiftKey ? 0.1 : 0.01;
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowDown":
        next = position - step;
        break;
      case "ArrowRight":
      case "ArrowUp":
        next = position + step;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    setPosition(next);
  };
  const percent = Math.round(position * 100);

  return (
    <div
      {...props}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={formatValueText(percent)}
      data-slot="compare-slider-handle"
      onKeyDown={handleKeyDown}
      className={cn(
        "group/handle pointer-events-none absolute inset-0 z-20 outline-none",
        className,
      )}
      style={style}
    >
      <span
        aria-hidden="true"
        data-slot="compare-slider-handle-hit"
        className={cn("absolute inset-y-0 w-[40px] -translate-x-1/2", hitClass)}
        style={{ left: `${position * 100}%` }}
      />
      <span
        className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_4px_rgb(0_0_0/0.6)]"
        style={{ left: `${position * 100}%` }}
      />
      <span
        data-slot="compare-slider-handle-hit"
        className={cn(
          "absolute top-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-popover text-popover-foreground shadow-md group-focus-visible/handle:ring-2 group-focus-visible/handle:ring-ring",
          hitClass,
        )}
        style={{ left: `clamp(16px, ${position * 100}%, calc(100% - 16px))` }}
      >
        <ChevronsLeftRight className="size-4" aria-hidden="true" />
      </span>
    </div>
  );
}
