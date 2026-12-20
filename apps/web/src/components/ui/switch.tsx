import { cn } from "@/lib/utils";
import type * as React from "react";
export function Switch({
  checked,
  onCheckedChange,
  size = "md",
  className,
  disabled,
  ...props
}: Omit<React.ComponentProps<"button">, "onChange"> & {
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
  size?: "sm" | "md";
}) {
  return (
    <button
      {...props}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange?.(!checked)}
      className={cn(
        "relative inline-flex shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 motion-reduce:transition-none",
        size === "sm" ? "h-5 w-9" : "h-6 w-11",
        checked ? "border-primary bg-primary" : "border-input bg-muted",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "block rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none",
          size === "sm" ? "size-3.5" : "size-4.5",
          checked
            ? size === "sm"
              ? "translate-x-4"
              : "translate-x-5"
            : "translate-x-0.5",
        )}
      />
    </button>
  );
}
