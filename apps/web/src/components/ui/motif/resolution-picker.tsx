"use client";

import { cn } from "@/lib/utils";

type Option = {
  value: string;
  label: string;
  disabled?: boolean | undefined;
  title?: string | undefined;
  ariaLabel?: string | undefined;
  showDot?: boolean | undefined;
};

export type PickerOption = string | Option;
export type PlatePickerProps<T extends string> = {
  options: readonly (T | (Option & { value: T }))[];
  value: T;
  onChange: (value: T) => void;
  "aria-label"?: string;
  className?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  maxSegments?: number;
};

function DotMatrix({ tier }: { tier: number }) {
  return (
    <svg
      aria-hidden="true"
      className="size-3 shrink-0 opacity-60"
      viewBox="0 0 16 16"
    >
      {Array.from({ length: tier * tier }, (_, index) => (
        <circle
          key={`${index % tier}-${Math.floor(index / tier)}`}
          cx={(((index % tier) + 0.5) * 16) / tier}
          cy={((Math.floor(index / tier) + 0.5) * 16) / tier}
          r={2.8 / tier}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

function PlatePicker<T extends string>({
  options,
  value,
  onChange,
  "aria-label": label,
  className,
  disabled,
  size = "md",
  showDots,
  maxSegments = showDots ? 5 : 4,
}: PlatePickerProps<T> & { showDots: boolean }) {
  const items: (Option & { value: T })[] = options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option,
  );
  const hasDot = (item: Option) =>
    showDots &&
    item.showDot !== false &&
    item.value.toLowerCase() !== "auto" &&
    item.label !== "自动";
  const dotItems = items.filter(hasDot);
  const selected = items.findIndex((item) => item.value === value);
  if (!items.length) return null;
  if (items.length > maxSegments)
    return (
      // biome-ignore lint/a11y/useSemanticElements: callers can provide the surrounding fieldset.
      <div
        role="group"
        aria-label={label}
        className={cn("grid min-w-0 grid-cols-4 gap-1", className)}
      >
        {items.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-label={item.ariaLabel}
            aria-pressed={item.value === value}
            disabled={disabled || item.disabled}
            title={item.title ?? item.label}
            className={cn(
              "min-h-8 rounded-md border px-1 text-xs disabled:opacity-45",
              item.value === value
                ? "border-foreground text-foreground"
                : "border-border text-muted-foreground enabled:hover:bg-muted",
            )}
            onClick={() => onChange(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: callers can provide the surrounding fieldset.
    <div
      role="group"
      aria-label={label}
      className={cn(
        "min-w-0 rounded-xl border border-border/60 bg-muted/60 p-1 dark:bg-muted/40",
        className,
      )}
    >
      <div
        className="relative grid gap-1"
        style={{
          gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
        }}
      >
        {selected >= 0 && (
          <span
            aria-hidden="true"
            data-slot="selection-plate"
            className="pointer-events-none absolute inset-y-0 left-0 rounded-lg border border-border/80 bg-background shadow-subtle transition-transform duration-[220ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none dark:bg-card"
            style={{
              width: `calc((100% - ${(items.length - 1) * 0.25}rem) / ${items.length})`,
              transform: `translateX(calc(${selected} * (100% + 0.25rem)))`,
            }}
          />
        )}
        {items.map((item) => {
          const dotIndex = dotItems.indexOf(item);
          const tier =
            dotItems.length === 2
              ? dotIndex === 0
                ? 2
                : 4
              : Math.min(4, (dotItems.length >= 4 ? 1 : 2) + dotIndex);
          return (
            <button
              type="button"
              key={item.value}
              aria-pressed={value === item.value}
              aria-label={item.ariaLabel}
              disabled={disabled || item.disabled}
              title={item.title ?? item.label}
              className={cn(
                "relative flex min-w-0 items-center justify-center gap-1 rounded-lg text-xs focus-visible:outline focus-visible:outline-ring disabled:opacity-45",
                size === "sm" ? "h-7 px-1.5" : "h-8 px-2",
                value === item.value
                  ? "font-semibold text-foreground"
                  : "text-muted-foreground enabled:hover:text-foreground",
              )}
              onClick={() => onChange(item.value)}
            >
              {dotIndex >= 0 && <DotMatrix tier={tier} />}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ResolutionPicker<T extends string>(props: PlatePickerProps<T>) {
  return <PlatePicker {...props} showDots />;
}

export function SegmentedPlatePicker<T extends string>(
  props: PlatePickerProps<T>,
) {
  return <PlatePicker {...props} showDots={false} />;
}
