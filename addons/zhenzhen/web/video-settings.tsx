"use client";

import { useEffect, useId, useState } from "react";
import { isReusableVideoMetadata } from "../server/video-models.js";
import { ZHENZHEN_VIDEO_METADATA_LABELS as labels } from "./video-labels";
import { videoProfile } from "./video-options.js";
export type VideoSettingsValue = {
  duration?: number | undefined;
  resolution?: string | undefined;
  aspectRatio?: string | undefined;
  providerOptions?: Record<string, unknown> | undefined;
};
const booleanFields = new Set([
  "generate_audio",
  "return_last_frame",
  "draft",
  "is_rec",
  "watermark",
  "keepOriginalSound",
  "prompt_extend",
  "prompt_optimizer",
]);
const numericFields = new Set([
  "seed",
  "duration",
  "frames",
  "soundStartTime",
  "soundEndTime",
  "soundInsertTime",
  "soundVolume",
  "originalAudioVolume",
  "safety_tolerance",
]);
const jsonFields = new Set([
  "content",
  "video_url",
  "audio_url",
  "audio_urls",
  "elementIds",
  "voiceIds",
  "multi_prompt",
]);
export function ZhenzhenVideoSettings({
  model,
  value,
  onChange,
  onValidityChange,
  surface = "canvas",
  disabled = false,
}: {
  surface?: "canvas" | "preference";
  disabled?: boolean;
  model: string;
  value: VideoSettingsValue;
  onChange: (patch: Partial<VideoSettingsValue>) => void;
  onValidityChange?: (valid: boolean) => void;
}) {
  const profile = videoProfile(model);
  const uid = useId();

  const native = (value.providerOptions?.zhenzhen ?? {}) as {
    metadata?: Record<string, unknown>;
    content?: unknown;
    motion?: unknown;
    audio_control?: unknown;
  };
  const metadata = native.metadata ?? {};
  const valid =
    !Object.values(native).includes(null) &&
    !Object.values(metadata).includes(null);
  useEffect(() => onValidityChange?.(valid), [valid, onValidityChange]);
  if (!profile) return <p role="alert">此型号尚未接入。</p>;
  const setNative = (key: string, field: unknown) => {
    const next = { ...native, [key]: field };
    onChange({
      providerOptions: {
        zhenzhen: Object.fromEntries(
          Object.entries(next).filter(([, v]) => v !== undefined),
        ),
      },
    });
  };
  const update = (key: string, field: unknown) =>
    setNative(
      "metadata",
      Object.fromEntries(
        Object.entries({ ...metadata, [key]: field }).filter(
          ([, v]) => v !== undefined,
        ),
      ),
    );
  const rules = profile.rules;
  const canvas = surface === "canvas";
  const operation = rules?.operation ?? "generate";
  const fieldClass =
    "mt-1 w-full rounded border border-border bg-card px-2 py-1.5 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
  const select = (
    field: "duration" | "resolution" | "aspectRatio",
    label: string,
    values: readonly (string | number)[],
  ) => (
    <label key={field} className="block text-xs">
      {label}
      {rules?.requiredFields?.includes(field) ? " *" : ""}
      <select
        disabled={disabled}
        aria-label={`ZHENZHEN ${label}`}
        className={fieldClass}
        value={value[field] ?? ""}
        onChange={(event) =>
          onChange({
            [field]: event.target.value
              ? field === "duration"
                ? Number(event.target.value)
                : event.target.value
              : undefined,
          })
        }
      >
        <option value="">供应商默认</option>
        {values.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div
      className="max-h-[60vh] space-y-3 overflow-y-auto pr-1"
      aria-label="ZHENZHEN 视频参数"
    >
      <p className="text-xs font-medium">
        {operation === "upscale"
          ? "视频超分"
          : operation === "finalize"
            ? "样片转成片"
            : "视频生成"}
      </p>
      <p className="text-[11px] text-muted-foreground">
        {rules?.promptRequired ? "提示词必填。" : "提示词可省略。"}
        {rules?.minImages ? ` 参考图片必填，至少 ${rules.minImages} 张。` : ""}
        {rules?.videoRequired ? " 参考视频必填。" : ""}
        {rules?.requiredFields?.length
          ? ` 必填字段：${rules.requiredFields.map((key) => labels[key.replace("metadata.", "")] ?? key).join("、")}。`
          : ""}
        {profile.model === "kling-lip-sync-video"
          ? " 音频 ID 或音频 URL 二选一；时间单位为毫秒。"
          : ""}
      </p>
      {operation === "generate" &&
        profile.limits.allowedDurations.length > 0 &&
        select("duration", "时长（秒）", profile.limits.allowedDurations)}
      {profile.limits.allowedResolutions.length > 0 &&
        select("resolution", "分辨率", profile.limits.allowedResolutions)}
      {profile.limits.allowedAspectRatios.length > 0 &&
        operation === "generate" &&
        select("aspectRatio", "宽高比", profile.limits.allowedAspectRatios)}
      {canvas &&
        rules?.maxVideos !== undefined &&
        rules.maxVideos > 0 &&
        rules.strategy !== "minimax-v2" && (
          <JsonField
            disabled={disabled}
            key={`${model}:video`}
            label={`参考视频 URL 列表${rules.videoRequired ? " *" : ""}（最多 ${rules.maxVideos}）`}
            value={
              metadata.video_url ??
              (rules.strategy === "upscaler" && Array.isArray(metadata.content)
                ? metadata.content.map(
                    (item) =>
                      (item as { video_url?: { url?: string } }).video_url?.url,
                  )
                : undefined)
            }
            onChange={(v) =>
              update(
                rules.strategy === "upscaler" ? "content" : "video_url",
                rules.strategy === "upscaler" && Array.isArray(v)
                  ? v.map((url) => ({ type: "video_url", video_url: { url } }))
                  : v,
              )
            }
            placeholder={'["https://…/source.mp4"]'}
          />
        )}
      {canvas &&
        rules &&
        rules.maxAudios > 0 &&
        rules.strategy !== "minimax-v2" && (
          <JsonField
            disabled={disabled}
            key={`${model}:audios`}
            label={`参考音频 URL 列表（最多 ${rules.maxAudios}）`}
            value={metadata.audio_urls ?? metadata.audio_url}
            onChange={(v) => update("audio_urls", v)}
          />
        )}
      {canvas && rules?.strategy === "minimax-v2" && (
        <JsonField
          disabled={disabled}
          key={`${model}:content`}
          label="多模态内容（text、图片、视频、音频及角色）"
          value={native.content}
          onChange={(v) => setNative("content", v)}
          placeholder={'[{"type":"text","text":"提示词"}]'}
        />
      )}
      {canvas && rules?.strategy === "minimax-v2" && (
        <JsonField
          disabled={disabled}
          key={`${model}:audio`}
          label="声音控制（可选）"
          value={native.audio_control}
          onChange={(v) => setNative("audio_control", v)}
        />
      )}
      {canvas && rules?.strategy === "motion" && (
        <JsonField
          disabled={disabled}
          key={`${model}:motion`}
          label="动效内容与模板（可选）"
          value={native.motion}
          onChange={(v) => setNative("motion", v)}
        />
      )}
      <details>
        {/* fieldset disables form controls, not the details toggle. */}
        <summary
          tabIndex={disabled ? -1 : undefined}
          aria-disabled={disabled || undefined}
          className={
            disabled
              ? "pointer-events-none cursor-not-allowed text-xs text-muted-foreground"
              : "cursor-pointer text-xs"
          }
          onClick={(event) => {
            if (disabled) event.preventDefault();
          }}
          onKeyDown={(event) => {
            if (disabled && (event.key === "Enter" || event.key === " "))
              event.preventDefault();
          }}
        >
          更多模型选项
        </summary>
        <div className="mt-3 space-y-3">
          {(rules?.metadataFields ?? ["extend_from_task_id"])
            .filter(
              (key) =>
                !["content", "video_url", "audio_url", "audio_urls"].includes(
                  key,
                ),
            )
            .filter((key) => canvas || isReusableVideoMetadata(key))
            .map((key) => {
              const label = labels[key] ?? key;
              const selected = metadata[key];
              if (booleanFields.has(key))
                return (
                  <label key={key} className="block text-xs">
                    {label}
                    <select
                      disabled={disabled}
                      aria-label={label}
                      className={fieldClass}
                      value={selected === undefined ? "" : String(selected)}
                      onChange={(event) =>
                        update(
                          key,
                          event.target.value === ""
                            ? undefined
                            : event.target.value === "true",
                        )
                      }
                    >
                      <option value="">供应商默认</option>
                      <option value="true">开启</option>
                      <option value="false">关闭</option>
                    </select>
                  </label>
                );
              if (jsonFields.has(key))
                return (
                  <JsonField
                    disabled={disabled}
                    key={`${model}:${key}`}
                    label={label}
                    value={selected}
                    onChange={(v) => update(key, v)}
                  />
                );
              const options =
                key === "quality"
                  ? ["Ultra", "Max", "High", "Medium", "Low"]
                  : key === "omni_reference_task_type"
                    ? ["auto", "reference", "edit", "extend"]
                    : key === "output_format"
                      ? ["mp4", "mov"]
                      : undefined;
              return (
                <label
                  key={key}
                  className="block text-xs"
                  htmlFor={`${uid}-${key}`}
                >
                  {label}
                  {rules?.requiredFields?.includes(`metadata.${key}`)
                    ? " *"
                    : ""}
                  {options ? (
                    <select
                      disabled={disabled}
                      id={`${uid}-${key}`}
                      value={String(selected ?? "")}
                      className={fieldClass}
                      onChange={(event) =>
                        update(key, event.target.value || undefined)
                      }
                    >
                      <option value="">供应商默认</option>
                      {options.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      disabled={disabled}
                      id={`${uid}-${key}`}
                      className={fieldClass}
                      type={numericFields.has(key) ? "number" : "text"}
                      value={String(selected ?? "")}
                      onChange={(event) =>
                        update(
                          key,
                          event.target.value === ""
                            ? undefined
                            : numericFields.has(key)
                              ? Number(event.target.value)
                              : event.target.value,
                        )
                      }
                    />
                  )}
                </label>
              );
            })}
        </div>
      </details>
    </div>
  );
}
function JsonField({
  label,
  value,
  onChange,
  placeholder = "JSON 数组或对象",
  disabled = false,
}: {
  label: string;
  value: unknown;
  onChange: (value: unknown) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(
    value === undefined ? "" : JSON.stringify(value),
  );
  const [error, setError] = useState(
    value === null ? "JSON 格式不正确，修正后才能生成。" : "",
  );
  const id = useId();
  return (
    <label className="block text-xs" htmlFor={id}>
      {label}
      <textarea
        disabled={disabled}
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        className="mt-1 min-h-16 w-full rounded border border-border bg-card px-2 py-1.5 font-mono text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        value={text}
        placeholder={placeholder}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          try {
            const parsed: unknown = next.trim() ? JSON.parse(next) : undefined;
            if (
              parsed !== undefined &&
              (parsed === null || typeof parsed !== "object")
            )
              throw new Error("Expected an array or object");
            onChange(parsed);
            setError("");
          } catch {
            // Persist an invalid value so closing the editor cannot submit stale valid options.
            onChange(null);
            setError("JSON 格式不正确，修正后才能生成。");
          }
        }}
      />
      {error && (
        <span id={`${id}-error`} role="alert" className="text-destructive">
          {error}
        </span>
      )}
    </label>
  );
}
