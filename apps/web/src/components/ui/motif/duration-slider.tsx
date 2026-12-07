"use client";

import { cn } from "@/lib/utils";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";

const PLAYHEAD_INSET = 2;
const MAX_DOTS = 24;

export interface DurationSliderProps {
  "aria-label"?: string;
  className?: string;
  disabled?: boolean;
  options?: readonly number[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  value: number;
  onCommit: (value: number) => void;
}

function rangeStops(min: number, max: number, step: number) {
  if (!Number.isFinite(min)) return [];
  if (!Number.isFinite(max) || max <= min) return [min];
  const count = Math.ceil((max - min) / step);
  if (!Number.isSafeInteger(count) || step <= 0) return [min, max];
  return [
    ...Array.from({ length: count }, (_, index) => min + index * step),
    max,
  ];
}

export function DurationSlider({
  "aria-label": ariaLabel,
  className,
  disabled,
  options,
  min = 0,
  max = min,
  step = 1,
  unit = "s",
  value,
  onCommit,
}: DurationSliderProps) {
  const pointer = useRef<number | null>(null);
  const draftValueRef = useRef(value);
  const [draft, setDraft] = useState<number | null>(null);
  const [hovering, setHovering] = useState(false);
  const stops = options
    ? Array.from(new Set(options.filter(Number.isFinite))).sort((a, b) => a - b)
    : rangeStops(min, max, step);
  const first = stops[0] ?? 0;
  const last = stops.at(-1) ?? first;
  if (stops.length === 0) return null;

  const blocked = disabled || stops.length === 1;
  const isDragging = !blocked && draft !== null;
  const span = last - first;
  const percent = (seconds: number) =>
    span > 0 ? ((seconds - first) / span) * 100 : 100;
  const inner = stops.slice(1, -1);
  const stride = Math.ceil(inner.length / MAX_DOTS);

  function nearest(seconds: number) {
    return stops.reduce(
      (best, stop) =>
        Math.abs(stop - seconds) < Math.abs(best - seconds) ? stop : best,
      first,
    );
  }

  const current = nearest(isDragging ? draft : value);
  const pct = percent(current);

  function updateFromPointer(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const fraction = Math.min(
      1,
      Math.max(0, (event.clientX - rect.left) / rect.width),
    );
    const next = nearest(first + fraction * span);
    draftValueRef.current = next;
    setDraft(next);
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId !== pointer.current) return;
    pointer.current = null;
    setDraft(null);
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture may already have ended on touch cancellation.
    }
    const next = nearest(draftValueRef.current);
    if (!blocked && next !== nearest(value)) onCommit(next);
  }

  function stepWithKey(event: KeyboardEvent<HTMLDivElement>) {
    if (blocked || pointer.current !== null) return;
    let index = stops.indexOf(current);
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowDown":
        index -= 1;
        break;
      case "ArrowRight":
      case "ArrowUp":
        index += 1;
        break;
      case "Home":
        index = 0;
        break;
      case "End":
        index = stops.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const next =
      stops[Math.max(0, Math.min(stops.length - 1, index))] ?? current;
    if (next !== current) onCommit(next);
  }

  return (
    <div className={cn("relative", className)}>
      <div
        role="slider"
        aria-label={ariaLabel}
        aria-valuemin={first}
        aria-valuemax={last}
        aria-valuenow={current}
        aria-valuetext={`${current}${unit}`}
        aria-disabled={blocked || undefined}
        tabIndex={blocked ? -1 : 0}
        className={cn(
          "peer relative flex h-9 w-full touch-none select-none items-center justify-center overflow-hidden rounded-lg bg-muted/40 ring-1 ring-inset ring-border/60 focus-visible:outline focus-visible:outline-ring",
          blocked ? "cursor-not-allowed opacity-50" : "cursor-ew-resize",
        )}
        onKeyDown={stepWithKey}
        onPointerEnter={() => setHovering(true)}
        onPointerLeave={() => setHovering(false)}
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => setHovering(false)}
        onPointerDown={(event) => {
          if (blocked || event.button !== 0 || pointer.current !== null) return;
          pointer.current = event.pointerId;
          draftValueRef.current = current;
          event.currentTarget.focus();
          try {
            event.currentTarget.setPointerCapture?.(event.pointerId);
          } catch {
            // A pointer released before capture can still end on this track.
          }
          updateFromPointer(event);
        }}
        onPointerMove={(event) => {
          if (!blocked && event.pointerId === pointer.current)
            updateFromPointer(event);
        }}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
        >
          <div
            className="absolute inset-y-0 left-0 border-r border-foreground/25 bg-foreground/12 dark:bg-accent/80"
            style={{ width: `${pct}%` }}
          />
          {inner
            .filter((_, index) => index % stride === 0)
            .map((stop) => (
              <span
                data-slot="duration-tick"
                key={stop}
                className="absolute top-1/2 size-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/35"
                style={{ left: `${percent(stop)}%` }}
              />
            ))}
          <span
            data-slot="duration-playhead"
            className="absolute top-1/2 h-5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground"
            style={{
              left: `clamp(${PLAYHEAD_INSET}px, ${pct}%, calc(100% - ${PLAYHEAD_INSET}px))`,
            }}
          />
        </div>
        <span
          aria-hidden="true"
          className="pointer-events-none relative text-xs font-medium tabular-nums"
        >
          {current}
          {unit}
        </span>
      </div>
      <span
        aria-hidden="true"
        data-slot="duration-hud"
        className={cn(
          "pointer-events-none absolute bottom-full z-10 mb-1 -translate-x-1/2 rounded bg-neutral-900 px-1.5 py-0.5 text-xs font-semibold text-white tabular-nums shadow-md transition-opacity motion-reduce:transition-none dark:ring-1 dark:ring-border",
          !blocked && "peer-focus-visible:opacity-100",
          !blocked && (hovering || isDragging) ? "opacity-100" : "opacity-0",
        )}
        style={{ left: `clamp(10%, ${pct}%, 90%)` }}
      >
        {current}
        {unit}
      </span>
      <div
        aria-hidden="true"
        className="mt-1 flex justify-between px-1 text-[10px] text-muted-foreground tabular-nums"
      >
        <span>
          {first}
          {unit}
        </span>
        {span > 0 && (
          <span>
            {last}
            {unit}
          </span>
        )}
      </div>
    </div>
  );
}
