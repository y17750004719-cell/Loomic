"use client";

import { type Field, isMedia } from "../workflow.js";

export const inputClass =
  "w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 text-sm";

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
        <select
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
        </select>
      ) : field.kind === "select" ? (
        <select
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
        </select>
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
