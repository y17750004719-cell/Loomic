"use client";

import { CircleHelp } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export function MidjourneyHelp({
  label,
  children,
}: {
  label: string;
  children: string;
}) {
  const id = useId();
  return (
    <span className="group/help relative inline-flex">
      <button
        type="button"
        aria-label={`${label}说明`}
        aria-describedby={id}
        className="rounded text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        <CircleHelp aria-hidden="true" size={13} />
      </button>
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-0 z-10 mb-1 hidden w-48 rounded border border-border bg-popover p-2 text-xs text-popover-foreground shadow-card group-hover/help:block group-focus-within/help:block"
      >
        {children}
      </span>
    </span>
  );
}

export function MidjourneyCapsuleSlider({
  label,
  help,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  help?: string;
  value: number;
  min: number;
  max: number;
  onChange(value: number): void;
}) {
  const [draft, setDraft] = useState(String(value));
  const lastCommitted = useRef<number | null>(null);
  const cancelBlur = useRef(false);
  useEffect(() => {
    setDraft(String(value));
    lastCommitted.current = null;
  }, [value]);
  const update = (next: number) => {
    const current = lastCommitted.current ?? value;
    lastCommitted.current = next;
    if (next !== current) onChange(next);
  };
  const commit = (raw: string) => {
    const trimmed = raw.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      setDraft(String(value));
      return;
    }
    const next = Math.max(min, Math.min(max, Number(trimmed)));
    setDraft(String(next));
    update(next);
  };
  const precision = String(value).split(".")[1]?.length ?? 0;
  const fraction =
    max === min ? 0 : Math.max(0, Math.min(1, (value - min) / (max - min)));
  const progress = `${String(fraction * 100)}%`;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5 text-xs">
        <span className="font-medium text-muted-foreground">{label}</span>
        {help && <MidjourneyHelp label={label}>{help}</MidjourneyHelp>}
        <input
          type="text"
          inputMode="numeric"
          translate="no"
          aria-label={`${label}当前值`}
          className="notranslate ml-auto h-6 w-12 rounded border border-transparent bg-transparent px-1 text-right tabular-nums text-foreground transition-colors hover:bg-muted/60 focus:border-border focus:bg-background/70 focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          value={draft}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            lastCommitted.current = null;
            setDraft(event.currentTarget.value);
          }}
          onBlur={() => {
            if (cancelBlur.current) {
              cancelBlur.current = false;
              return;
            }
            commit(draft);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              cancelBlur.current = true;
              lastCommitted.current = null;
              setDraft(String(value));
              event.currentTarget.blur();
              return;
            }
            if (event.key === "Enter") {
              event.preventDefault();
              commit(draft);
              event.currentTarget.blur();
              return;
            }
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              const draftValue = draft.trim();
              const baseValue = lastCommitted.current ?? value;
              const parsed =
                /^-?\d+$/.test(draftValue) || draft === String(baseValue)
                  ? Number(draftValue)
                  : baseValue;
              const delta =
                (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1);
              const next = Math.max(min, Math.min(max, parsed + delta));
              setDraft(String(next));
              update(next);
            }
          }}
        />
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        value={value}
        className="h-6 w-full cursor-pointer appearance-none rounded-full bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:[background:inherit] [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-border [&::-moz-range-progress]:h-1 [&::-moz-range-progress]:rounded-full [&::-moz-range-progress]:bg-foreground [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-foreground"
        style={{
          backgroundImage: `linear-gradient(to right, var(--foreground) ${progress}, var(--border) ${progress})`,
          backgroundSize: "100% 4px",
          backgroundPosition: "center",
          backgroundRepeat: "no-repeat",
        }}
        step={precision ? String(10 ** -precision) : "1"}
        onChange={(event) => {
          const next = event.currentTarget.valueAsNumber;
          setDraft(String(next));
          update(next);
        }}
      />
    </div>
  );
}
