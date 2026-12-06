"use client";

import { cn } from "@/lib/utils";
import type { KeyboardEvent, PointerEvent } from "react";
import { useRef } from "react";
import { usePrefersReducedMotion } from "./use-prefers-reduced-motion";

const motes = Array.from({ length: 12 }, (_, index) => {
  const bits = Math.imul(index + 1, 2246822519) >>> 0;
  return {
    id: bits,
    top: 15 + (bits % 70),
    duration: 2 + (bits % 17) / 10,
    delay: -(bits % 27) / 10,
  };
});

type StrengthOption<T extends string> = {
  value: T;
  label: string;
  description?: string;
};

export function StrengthSlider<T extends string>({
  options,
  value,
  onChange,
  "aria-label": label,
  className,
}: {
  options: readonly (T | StrengthOption<T>)[];
  value: T;
  onChange: (value: T) => void;
  "aria-label": string;
  className?: string;
}) {
  const pointer = useRef<number | null>(null);
  const reduced = usePrefersReducedMotion();
  const choices = options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option,
  );
  const selected = Math.max(
    0,
    choices.findIndex((choice) => choice.value === value),
  );
  const last = choices.length - 1;
  if (last < 0) return null;
  const stopPct = (index: number) => (last === 0 ? 100 : (index / last) * 100);
  const trackLeft = (index: number) =>
    `clamp(4px, ${stopPct(index)}%, calc(100% - 4px))`;

  function choose(index: number) {
    const option = choices[Math.max(0, Math.min(last, index))];
    if (option && option.value !== value) onChange(option.value);
  }

  function chooseAt(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const clampedPct = Math.max(
      0,
      Math.min(1, (event.clientX - rect.left) / rect.width),
    );
    choose(Math.round(clampedPct * last));
  }

  function step(event: KeyboardEvent<HTMLDivElement>) {
    switch (event.key) {
      case "ArrowRight":
      case "ArrowUp":
        choose(selected + 1);
        break;
      case "ArrowLeft":
      case "ArrowDown":
        choose(selected - 1);
        break;
      case "Home":
        choose(0);
        break;
      case "End":
        choose(last);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <div className={cn("space-y-1.5", className)}>
      <div
        role="slider"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={selected}
        aria-valuetext={choices[selected]?.label}
        tabIndex={0}
        className="relative h-8 touch-none cursor-ew-resize select-none rounded-lg bg-muted/40 ring-1 ring-inset ring-border/60 focus-visible:outline focus-visible:outline-ring"
        onKeyDown={step}
        onPointerDown={(event) => {
          if (event.button !== 0 || pointer.current !== null) return;
          pointer.current = event.pointerId;
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture?.(event.pointerId);
          chooseAt(event);
        }}
        onPointerMove={(event) => {
          if (pointer.current === event.pointerId) chooseAt(event);
        }}
        onPointerUp={(event) => {
          if (pointer.current !== event.pointerId) return;
          chooseAt(event);
          pointer.current = null;
        }}
        onPointerCancel={() => {
          pointer.current = null;
        }}
        onLostPointerCapture={() => {
          pointer.current = null;
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
        >
          <div
            data-slot="strength-fill"
            className={cn(
              "absolute inset-y-0 left-0 bg-foreground/12 transition-[width] duration-150 motion-reduce:transition-none dark:bg-accent",
              pointer.current !== null && "transition-none",
            )}
            style={{ width: `${stopPct(selected)}%` }}
          >
            {selected === last &&
              !reduced &&
              motes.map(({ id, top, duration, delay }) => (
                <span
                  data-slot="strength-mote"
                  className="motif-mote absolute inset-0 motion-reduce:hidden"
                  key={id}
                  style={{
                    animation: `strength-mote ${duration}s ${delay}s linear infinite`,
                  }}
                >
                  <span
                    className="absolute size-1 rounded-full bg-foreground/65"
                    style={{ top: `${top}%` }}
                  />
                </span>
              ))}
          </div>
          <div data-slot="strength-ticks" className="absolute inset-0">
            {choices.map(({ value }, index) => (
              <span
                key={value}
                className="absolute top-1/2 size-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/25"
                style={{ left: trackLeft(index) }}
              />
            ))}
          </div>
          <span
            data-slot="strength-playhead"
            className={cn(
              "absolute top-1/2 h-5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-1 ring-black/15 transition-[left] duration-150 motion-reduce:transition-none",
              pointer.current !== null && "transition-none",
            )}
            style={{ left: trackLeft(selected) }}
          />
        </div>
      </div>
      <div className="relative h-4">
        {choices.map((choice, index) => (
          <button
            key={choice.value}
            type="button"
            tabIndex={-1}
            title={"description" in choice ? choice.description : undefined}
            className={cn(
              "absolute top-0 whitespace-nowrap rounded px-1 py-0.5 text-[10px]",
              index === last
                ? "-translate-x-full text-right"
                : index === 0
                  ? "text-left"
                  : "-translate-x-1/2 text-center",
              index === selected
                ? "font-semibold text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
            style={{ left: `${stopPct(index)}%` }}
            onClick={() => choose(index)}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}
