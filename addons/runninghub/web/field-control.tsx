"use client";

import type { ComponentProps } from "react";
import { type Field, isMedia } from "../workflow.js";

export const inputClass =
  "w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-muted/70";

export function RunningHubSelect({
  children,
  ...props
}: ComponentProps<"select">) {
  return (
    <span className="relative block min-w-0">
      <select {...props} className={`${inputClass} appearance-none pr-8`}>
        {children}
      </select>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 size-2 -translate-y-3/4 rotate-45 border-r border-b border-muted-foreground"
      />
    </span>
  );
}

export function numberInput(value: string) {
  return value === "" ? undefined : Number(value);
}

export function FieldControl({
  id,
  field,
  value,
  set,
  images = [],
  connected,
  mediaHint = "选择素材或接线",
  disabled = false,
}: {
  id: string;
  field: Field;
  value: Field["defaultValue"];
  set: (value: Field["defaultValue"]) => void;
  images?: readonly { assetId: string; label: string }[];
  connected?: string | undefined;
  mediaHint?: string;
  disabled?: boolean;
}) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id}>
        {field.label}
        {field.required ? " *" : ""}
      </label>
      {isMedia(field) ? (
        <RunningHubSelect
          id={id}
          disabled={disabled || !!connected}
          className={inputClass}
          value={connected ? "" : String(value ?? "")}
          onChange={(event) => set(event.target.value)}
        >
          <option value="">
            {connected ? `来自 ${connected}` : mediaHint}
          </option>
          {images.map((image) => (
            <option key={image.assetId} value={image.assetId}>
              {image.label}
            </option>
          ))}
        </RunningHubSelect>
      ) : field.kind === "select" ? (
        <RunningHubSelect
          id={id}
          disabled={disabled}
          className={inputClass}
          value={String(value ?? "")}
          onChange={(event) => set(event.target.value || undefined)}
        >
          <option value="">请选择</option>
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </RunningHubSelect>
      ) : field.kind === "boolean" ? (
        <input
          id={id}
          disabled={disabled}
          type="checkbox"
          checked={value === true}
          onChange={(event) => set(event.currentTarget.checked)}
        />
      ) : field.multiline ? (
        <textarea
          id={id}
          disabled={disabled}
          className={inputClass}
          rows={3}
          maxLength={field.maxLength}
          value={String(value ?? "")}
          onChange={(event) => set(event.target.value)}
        />
      ) : (
        <input
          id={id}
          disabled={disabled}
          className={inputClass}
          type={field.kind === "number" ? "number" : "text"}
          min={field.min}
          max={field.max}
          maxLength={field.maxLength}
          step={field.kind === "number" ? (field.step ?? "any") : undefined}
          value={String(value ?? "")}
          onChange={(event) =>
            set(
              field.kind === "number"
                ? numberInput(event.currentTarget.value)
                : event.currentTarget.value,
            )
          }
        />
      )}
    </div>
  );
}
