import { useState } from "react";
import {
  ZHENZHEN_IMAGE_QUALITIES,
  getZhenzhenImageCapabilities,
} from "../image-options.js";
import type { ImageSvgReasoningEffort } from "../image-types.js";
import type { ImageSettingsValue } from "./types.js";
import type { ImageProviderSettingsProps } from "./types.js";

export function ZhenzhenImageSettings({
  surface,
  disabled = false,
  model,
  value,
  quality = "high",
  onChange,
}: ImageProviderSettingsProps) {
  const [sizeDraft, setSizeDraft] = useState<string>();
  if (!model) return null;
  const detected = getZhenzhenImageCapabilities(model.model ?? model.id);
  const capabilities = {
    ...detected,
    imageCapabilities: model.imageCapabilities ?? detected.imageCapabilities,
  };
  const supportsOutputFormat =
    capabilities.imageCapabilities.outputFormats.length > 0;
  const supportsComplexity =
    !!capabilities.imageCapabilities.complexityLevels?.length;
  const svgCapabilities = capabilities.imageCapabilities.svg;
  const format = value.outputFormat;
  const update = (patch: Partial<ImageSettingsValue>) =>
    onChange({ ...value, ...patch });
  const updateSize = (text: string) => {
    const size = text.trim().toLowerCase();
    setSizeDraft(text);
    if (/^[1-9]\d{1,4}x[1-9]\d{1,4}$/.test(size)) {
      update({ size });
    } else if (/^[1-9]\d{0,3}:[1-9]\d{0,3}$/.test(size)) {
      update({
        size: undefined,
        aspectRatio: size,
        ...(value.resolution === "auto" ? { resolution: undefined } : {}),
      });
    } else if (size === "auto") {
      update({ size: undefined, resolution: "auto" });
    } else if (size === "") {
      update({
        size: undefined,
        ...(value.resolution === "auto" ? { resolution: undefined } : {}),
      });
    }
  };
  const choices = [
    {
      field: "quality" as const,
      label: "质量",
      selected: value.quality ?? quality,
      options: ZHENZHEN_IMAGE_QUALITIES,
    },
    {
      field: "background" as const,
      label: "背景",
      selected: value.background ?? "auto",
      options: [
        ["auto", "自动"],
        ["transparent", "透明"],
        ["opaque", "不透明"],
      ],
    },
    ...(supportsComplexity && format !== "gif"
      ? [
          {
            field: "complexity" as const,
            label: "复杂度",
            selected: value.complexity ?? "high",
            options: [
              ["low", "低"],
              ["medium", "中"],
              ["high", "高"],
            ],
          },
        ]
      : []),
    {
      field: "moderation" as const,
      label: "内容审核",
      selected: value.moderation ?? "low",
      options: [
        ["low", "低"],
        ["auto", "自动"],
      ],
    },
  ];
  return (
    <>
      {surface !== "preference" &&
        capabilities.imageCapabilities.supportsExactSize && (
          <label className="mt-5 block text-xs">
            <span className="mb-2 block font-medium">指定尺寸（可选）</span>
            <input
              disabled={disabled}
              aria-label="ZHENZHEN 指定尺寸"
              placeholder="auto、16:9 或 1024x1024"
              value={
                sizeDraft ??
                value.size ??
                (value.resolution === "auto" ? "auto" : "")
              }
              onBlur={() => setSizeDraft(undefined)}
              onChange={(event) => updateSize(event.target.value)}
              className="h-8 w-full rounded-md border border-border bg-transparent px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            />
            <span className="mt-1 block text-muted-foreground">
              填写后优先使用此尺寸；选择下方比例或分辨率会清除此值。
            </span>
          </label>
        )}
      {supportsOutputFormat &&
        choices.map(({ field, label, selected, options }) => (
          <fieldset key={field} className="mt-5">
            <legend className="mb-2 text-xs font-medium">{label}</legend>
            <div className="grid grid-cols-3 gap-2">
              {options.map(([key, text]) => (
                <button
                  disabled={disabled}
                  key={key}
                  type="button"
                  aria-pressed={selected === key}
                  onClick={() =>
                    update({ [field]: key } as Partial<ImageSettingsValue>)
                  }
                  className={`h-8 rounded-md border text-xs transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${selected === key ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
                >
                  {text}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
      {(format === "jpg" || format === "webp") && (
        <label className="mt-5 block text-xs">
          <span className="mb-2 flex items-center justify-between font-medium">
            <span>压缩</span>
            <output>{value.outputCompression ?? 100}%</output>
          </span>
          <input
            disabled={disabled}
            aria-label="输出压缩"
            type="range"
            min={0}
            max={100}
            step={1}
            value={value.outputCompression ?? 100}
            onChange={(event) =>
              update({ outputCompression: Number(event.target.value) })
            }
            className="w-full accent-foreground"
          />
        </label>
      )}
      {format === "gif" && (
        <div className="mt-5 space-y-4">
          <label className="block text-xs">
            <span className="mb-2 flex items-center justify-between font-medium">
              <span>帧数</span>
              <output>{value.frameCount ?? 9}</output>
            </span>
            <input
              disabled={disabled}
              aria-label="GIF 帧数"
              type="range"
              min={2}
              max={16}
              step={1}
              value={value.frameCount ?? 9}
              onChange={(event) =>
                update({ frameCount: Number(event.target.value) })
              }
              className="w-full accent-foreground"
            />
          </label>
          <label className="block text-xs">
            <span className="mb-2 block font-medium">每帧时长（ms）</span>
            <input
              disabled={disabled}
              aria-label="GIF 每帧时长"
              type="number"
              min={20}
              step={10}
              value={value.frameDurationMs ?? 200}
              onChange={(event) =>
                update({ frameDurationMs: Number(event.target.value) })
              }
              className="h-8 w-full rounded-md border border-border bg-transparent px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            />
          </label>
        </div>
      )}
      {format === "svg" && svgCapabilities && (
        <div className="mt-5 space-y-3">
          <p className="text-xs text-muted-foreground">
            SVG 模型：{svgCapabilities.model ?? "gpt-5.4-mini"}
          </p>
          <label className="block text-xs font-medium">
            SVG 推理强度
            <select
              disabled={disabled}
              aria-label="SVG 推理强度"
              value={value.svg?.reasoning?.effort ?? ""}
              onChange={(event) =>
                update({
                  svg: {
                    ...(svgCapabilities.model
                      ? { model: svgCapabilities.model }
                      : {}),
                    ...(event.target.value
                      ? {
                          reasoning: {
                            effort: event.target
                              .value as ImageSvgReasoningEffort,
                          },
                        }
                      : {}),
                  },
                })
              }
              className="mt-2 h-8 w-full rounded-md border border-border bg-transparent px-2 text-xs"
            >
              <option value="">默认</option>
              {svgCapabilities.reasoningEfforts.map((effort) => (
                <option key={effort} value={effort}>
                  {effort}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </>
  );
}
