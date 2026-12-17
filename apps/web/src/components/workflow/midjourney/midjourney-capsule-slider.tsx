"use client";

import { useRef } from "react";

export function MidjourneyCapsuleSlider({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange(value: number): void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const fraction = Math.max(0, Math.min(1, (value - min) / (max - min)));
  function update(clientX: number) {
    const rect = track.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    onChange(
      Math.round(
        min +
          Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) *
            (max - min),
      ),
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span>{label}</span>
        <output
          translate="no"
          className="notranslate tabular-nums text-muted-foreground"
        >
          {value}
        </output>
      </div>
      <div
        ref={track}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-disabled={disabled || undefined}
        className={`relative h-9 touch-none rounded-lg bg-muted/40 ring-1 ring-inset ring-border/60 ${disabled ? "opacity-40" : "cursor-pointer"}`}
        onPointerDown={(event) => {
          if (disabled) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          update(event.clientX);
        }}
        onPointerMove={(event) => {
          if (
            !disabled &&
            event.currentTarget.hasPointerCapture(event.pointerId)
          )
            update(event.clientX);
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          const step = Math.max(1, Math.round((max - min) / 100));
          if (event.key === "ArrowLeft" || event.key === "ArrowDown")
            onChange(Math.max(min, value - step));
          else if (event.key === "ArrowRight" || event.key === "ArrowUp")
            onChange(Math.min(max, value + step));
          else if (event.key === "Home") onChange(min);
          else if (event.key === "End") onChange(max);
          else return;
          event.preventDefault();
        }}
      >
        <span
          className="absolute inset-y-0 left-0 rounded-lg bg-foreground/10 dark:bg-accent/70 motion-reduce:transition-none"
          style={{ width: `${fraction * 100}%` }}
        />
        <span
          className="absolute top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground"
          style={{ left: `${fraction * 100}%` }}
        />
      </div>
    </div>
  );
}
