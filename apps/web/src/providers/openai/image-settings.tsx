import { SegmentedPlatePicker } from "@/components/ui/motif/resolution-picker";
import {
  type ImageBackground,
  type ImageComplexity,
  type ImageSvgReasoningEffort,
  getOpenAIImageCapabilities,
} from "@loomic/shared";
import { useState } from "react";
import type { ImageSettingsValue } from "../image-options";
import type { ImageProviderSettingsProps } from "../image-settings";

export function OpenAIImageSettings({
  surface,
  disabled = false,
  model,
  value,
  mode = "text-to-image",
  onChange,
}: ImageProviderSettingsProps) {
  const [sizeDraft, setSizeDraft] = useState<string>();
  if (!model) return null;
  const capabilities = getOpenAIImageCapabilities(
    model.capabilityModel ?? model.model ?? model.id,
  );
  const imageCapabilities =
    model.imageCapabilities ?? capabilities.imageCapabilities;
  const inputFidelities =
    imageCapabilities.inputFidelities ?? capabilities.inputFidelities;
  const background = value.background ?? "auto";
  const outputCompression = value.outputCompression ?? 100;
  const complexity = value.complexity ?? "high";
  const frameCount = value.frameCount ?? 9;
  const frameDurationMs = value.frameDurationMs ?? 200;
  const outputFormat = value.outputFormat;
  const update = (patch: Partial<ImageSettingsValue>) =>
    onChange({
      ...value,
      ...patch,
    });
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
  const handleBackgroundChange = (background: ImageBackground) =>
    update({
      background,
      ...(background === "transparent" &&
      (outputFormat === "jpg" || outputFormat === "gif")
        ? {
            outputFormat: "png",
            outputCompression: undefined,
            frameCount: undefined,
            frameDurationMs: undefined,
          }
        : {}),
    });
  const handleOutputCompressionChange = (outputCompression: number) =>
    update({ outputCompression });
  const handleComplexityChange = (complexity: ImageComplexity) =>
    update({ complexity });
  const handleFrameCountChange = (frameCount: number) => update({ frameCount });
  const handleFrameDurationChange = (frameDurationMs: number) =>
    update({ frameDurationMs });
  const updateSvg = (
    patch: Partial<NonNullable<ImageSettingsValue["svg"]>>,
  ) => {
    const svg = { ...(value.svg ?? {}), ...patch };
    update(svg.model || svg.reasoning?.effort ? { svg } : { svg: undefined });
  };
  return (
    <>
      {surface !== "preference" &&
        (imageCapabilities.supportsExactSize ||
          imageCapabilities.supportsCustomSize) && (
          <label className="mt-5 block text-xs font-medium">
            请求尺寸
            <input
              disabled={disabled}
              aria-label="OpenAI 请求尺寸"
              value={
                sizeDraft ??
                value.size ??
                (value.resolution === "auto" ? "auto" : "")
              }
              onBlur={() => setSizeDraft(undefined)}
              placeholder="跟随尺寸设置；或填写 auto / 3:2 / 1536x1024"
              onChange={(event) => updateSize(event.target.value)}
              className="mt-2 h-8 w-full rounded-md border border-border bg-transparent px-2 font-mono text-xs"
            />
          </label>
        )}
      {!!imageCapabilities.moderationLevels?.length && (
        <fieldset className="mt-5">
          <legend className="mb-2 text-xs font-medium">内容审核</legend>
          <SegmentedPlatePicker
            aria-label="OpenAI 内容审核"
            disabled={disabled}
            value={
              value.moderation ??
              imageCapabilities.moderationLevels[0] ??
              "auto"
            }
            options={imageCapabilities.moderationLevels.map((value) => ({
              value,
              label: value === "auto" ? "自动" : "较宽松",
            }))}
            onChange={(moderation) => update({ moderation })}
          />
        </fieldset>
      )}
      {mode === "image-to-image" && inputFidelities.length > 0 && (
        <fieldset className="mt-5">
          <legend className="mb-2 text-xs font-medium">
            参考图保真度（仅图片编辑）
          </legend>
          <SegmentedPlatePicker
            aria-label="参考图保真度"
            disabled={disabled}
            value={value.inputFidelity ?? ""}
            options={[
              { value: "", label: "默认" },
              ...inputFidelities.map((value) => ({
                value,
                label: value === "high" ? "高" : "低",
              })),
            ]}
            onChange={(inputFidelity) =>
              update({ inputFidelity: inputFidelity || undefined })
            }
          />
        </fieldset>
      )}
      {!!imageCapabilities.backgrounds?.length && (
        <fieldset className="mt-5">
          <legend className="mb-2 text-xs font-medium">背景</legend>
          <SegmentedPlatePicker
            disabled={disabled}
            value={background}
            options={(
              [
                { value: "auto", label: "自动" },
                { value: "transparent", label: "透明" },
                { value: "opaque", label: "不透明" },
              ] as const
            ).filter(({ value }) =>
              imageCapabilities.backgrounds?.includes(value),
            )}
            onChange={handleBackgroundChange}
          />
        </fieldset>
      )}
      {imageCapabilities.supportsOutputCompression === true &&
        (outputFormat === "jpg" || outputFormat === "webp") && (
          <label className="mt-5 block text-xs">
            <span className="mb-2 flex items-center justify-between font-medium">
              <span>压缩</span>
              <output>{outputCompression}%</output>
            </span>
            <input
              disabled={disabled}
              aria-label="输出压缩"
              type="range"
              min={0}
              max={100}
              step={1}
              value={outputCompression}
              onChange={(event) =>
                handleOutputCompressionChange(Number(event.target.value))
              }
              className="w-full accent-foreground"
            />
          </label>
        )}
      {!!imageCapabilities.complexityLevels?.length && (
        <fieldset className="mt-5">
          <legend className="mb-2 text-xs font-medium">复杂度</legend>
          <SegmentedPlatePicker
            disabled={disabled}
            value={complexity}
            options={(
              [
                { value: "low", label: "低" },
                { value: "medium", label: "中" },
                { value: "high", label: "高" },
              ] as const
            ).filter(({ value }) =>
              imageCapabilities.complexityLevels?.includes(value),
            )}
            onChange={handleComplexityChange}
          />
        </fieldset>
      )}
      {outputFormat === "gif" && (
        <div className="mt-5 space-y-4">
          <label className="block text-xs">
            <span className="mb-2 flex items-center justify-between font-medium">
              <span>帧数</span>
              <output>{frameCount}</output>
            </span>
            <input
              disabled={disabled}
              aria-label="GIF 帧数"
              type="range"
              min={2}
              max={16}
              step={1}
              value={frameCount}
              onChange={(event) =>
                handleFrameCountChange(Number(event.target.value))
              }
              className="w-full accent-foreground"
            />
          </label>
          <label className="block text-xs">
            <span className="mb-2 flex items-center justify-between font-medium">
              <span>每帧时长</span>
              <output>{frameDurationMs} ms</output>
            </span>
            <input
              disabled={disabled}
              aria-label="GIF 每帧时长"
              type="range"
              min={20}
              max={2000}
              step={10}
              value={frameDurationMs}
              onChange={(event) =>
                handleFrameDurationChange(Number(event.target.value))
              }
              className="w-full accent-foreground"
            />
          </label>
        </div>
      )}
      {outputFormat === "svg" && imageCapabilities.svg && (
        <div className="mt-5 space-y-4">
          <label className="block text-xs font-medium">
            SVG 模型（可选）
            <input
              disabled={disabled}
              aria-label="SVG 模型"
              value={value.svg?.model ?? ""}
              onChange={(event) =>
                updateSvg({ model: event.target.value.trim() || undefined })
              }
              className="mt-2 h-8 w-full rounded-md border border-border bg-transparent px-2 text-xs"
            />
          </label>
          <label className="block text-xs font-medium">
            SVG 推理强度
            <select
              disabled={disabled}
              aria-label="SVG 推理强度"
              value={value.svg?.reasoning?.effort ?? ""}
              onChange={(event) =>
                updateSvg({
                  reasoning: event.target.value
                    ? { effort: event.target.value as ImageSvgReasoningEffort }
                    : undefined,
                })
              }
              className="mt-2 h-8 w-full rounded-md border border-border bg-transparent px-2 text-xs"
            >
              <option value="">默认</option>
              {imageCapabilities.svg.reasoningEfforts.map((effort) => (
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
