"use client";
import { useEffect, useId, useState } from "react";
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
const labels: Record<string, string> = {
  video_url: "参考视频 URL 列表",
  audio_url: "参考音频 URL 列表",
  audio_urls: "参考音频 URL 列表",
  draft_task_id: "已完成的样片任务 ID",
  draft_cache: "已完成样片的缓存 ID",
  generate_audio: "生成声音",
  return_last_frame: "返回尾帧",
  draft: "生成 480p 样片",
  duration: "自动时长（填 -1）",
  seed: "随机种子",
  quality: "修复模型",
  omni_reference_task_type: "参考方式",
  keepOriginalSound: "保留原声",
  characterOrientation: "主体朝向",
  sessionId: "人脸会话 ID",
  faceId: "人脸 ID",
  audioId: "音频 ID",
  script_name: "剧本名称",
  output_format: "成片格式",
  frames: "帧数（22+17n）",
  content: "多模态参考素材",
  elementIds: "主体 ID 列表",
  voiceIds: "音色 ID 列表",
};
export function ZhenzhenVideoSettings({
  model,
  value,
  onChange,
  onValidityChange,
}: {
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
      {rules?.maxVideos !== undefined &&
        rules.maxVideos > 0 &&
        rules.strategy !== "minimax-v2" && (
          <JsonField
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
      {rules && rules.maxAudios > 0 && rules.strategy !== "minimax-v2" && (
        <JsonField
          key={`${model}:audios`}
          label={`参考音频 URL 列表（最多 ${rules.maxAudios}）`}
          value={metadata.audio_urls ?? metadata.audio_url}
          onChange={(v) => update("audio_urls", v)}
        />
      )}
      {rules?.strategy === "minimax-v2" && (
        <JsonField
          key={`${model}:content`}
          label="多模态内容（text、图片、视频、音频及角色）"
          value={native.content}
          onChange={(v) => setNative("content", v)}
          placeholder={'[{"type":"text","text":"提示词"}]'}
        />
      )}
      {rules?.strategy === "minimax-v2" && (
        <JsonField
          key={`${model}:audio`}
          label="声音控制（可选）"
          value={native.audio_control}
          onChange={(v) => setNative("audio_control", v)}
        />
      )}
      {rules?.strategy === "motion" && (
        <JsonField
          key={`${model}:motion`}
          label="动效内容与模板（可选）"
          value={native.motion}
          onChange={(v) => setNative("motion", v)}
        />
      )}
      <details>
        <summary className="cursor-pointer text-xs">更多模型选项</summary>
        <div className="mt-3 space-y-3">
          {(rules?.metadataFields ?? ["extend_from_task_id"])
            .filter(
              (key) =>
                !["content", "video_url", "audio_url", "audio_urls"].includes(
                  key,
                ),
            )
            .map((key) => {
              const label = labels[key] ?? key;
              const selected = metadata[key];
              if (booleanFields.has(key))
                return (
                  <label key={key} className="block text-xs">
                    {label}
                    <select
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
}: {
  label: string;
  value: unknown;
  onChange: (value: unknown) => void;
  placeholder?: string;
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
