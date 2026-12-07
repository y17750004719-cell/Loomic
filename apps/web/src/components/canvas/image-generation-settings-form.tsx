"use client";
import { ImageProviderSettings } from "../../providers/image-settings";
import {
  ResolutionPicker,
  SegmentedPlatePicker,
} from "../ui/motif/resolution-picker";
import type { ImageGeneratorControlsProps } from "./image-generator-controls";
import { ImageSizeControls } from "./image-size-controls";

export const QUALITIES = [
  { value: "auto", label: "自动" },
  { value: "max", label: "最高" },
  { value: "xhigh", label: "超高" },
  { value: "high", label: "高" },
  { value: "medium", label: "中" },
  { value: "low", label: "低" },
] as const;
const THINKING_LEVELS = [
  { value: "minimal", label: "最低" },
  { value: "medium", label: "中等" },
  { value: "high", label: "高" },
] as const;

export function ImageGenerationSettingsForm({
  ratio,
  resolution,
  customRatio,
  sizeError,
  dimensions,
  quality,
  thinkingLevel,
  outputFormat,
  outputOptions,
  imageMode,
  currentModel,
  choices,
  handleAspectRatioChange,
  handleCustomRatioChange,
  handleResolutionChange,
  handleQualityChange,
  handleThinkingLevelChange,
  handleOutputFormatChange,
  handleOutputOptionsChange,
  surface = "canvas",
  disabled = false,
}: Pick<
  ImageGeneratorControlsProps,
  | "ratio"
  | "resolution"
  | "customRatio"
  | "sizeError"
  | "dimensions"
  | "quality"
  | "thinkingLevel"
  | "outputFormat"
  | "outputOptions"
  | "imageMode"
  | "currentModel"
  | "choices"
  | "handleAspectRatioChange"
  | "handleCustomRatioChange"
  | "handleResolutionChange"
  | "handleQualityChange"
  | "handleThinkingLevelChange"
  | "handleOutputFormatChange"
  | "handleOutputOptionsChange"
> & { surface?: "canvas" | "preference"; disabled?: boolean }) {
  return (
    <>
      {choices.resolutions.length > 0 && (
        <fieldset className="mb-5">
          <legend className="mb-2 text-xs font-medium">清晰度</legend>
          <ResolutionPicker
            aria-label="清晰度"
            value={resolution}
            disabled={disabled}
            size={choices.resolutions.length >= 5 ? "sm" : "md"}
            options={choices.resolutions.map((value) => {
              const label = value === "auto" ? "自动" : value.toUpperCase();
              return {
                value,
                label,
                showDot: value !== "auto",
                ariaLabel: `清晰度 ${label}`,
              };
            })}
            onChange={handleResolutionChange}
          />
        </fieldset>
      )}
      {currentModel?.optionsProvider !== "zhenzhen" &&
        choices.qualities.length > 0 && (
          <fieldset>
            <legend className="mb-2 text-xs font-medium">质量</legend>
            <SegmentedPlatePicker
              aria-label="质量"
              value={quality}
              disabled={disabled}
              options={QUALITIES.filter((option) =>
                choices.qualities.includes(option.value),
              )}
              onChange={handleQualityChange}
            />
          </fieldset>
        )}
      {!!currentModel?.imageCapabilities?.thinkingLevels?.length && (
        <fieldset className="mb-5">
          <legend className="mb-2 text-xs font-medium">思考等级</legend>
          <SegmentedPlatePicker
            aria-label="思考等级"
            value={thinkingLevel}
            disabled={disabled}
            options={THINKING_LEVELS.filter((option) =>
              currentModel.imageCapabilities?.thinkingLevels?.includes(
                option.value,
              ),
            )}
            onChange={handleThinkingLevelChange}
          />
        </fieldset>
      )}
      {choices.formats.length > 0 && (
        <fieldset className="mt-5">
          <legend className="mb-2 text-xs font-medium">输出格式</legend>
          <SegmentedPlatePicker
            aria-label="输出格式"
            value={outputFormat ?? "png"}
            disabled={disabled}
            size={choices.formats.length >= 5 ? "sm" : "md"}
            maxSegments={5}
            options={choices.formats.map((value) => ({
              value,
              label:
                value === "jpg"
                  ? "JPEG"
                  : value === "webp"
                    ? "WebP"
                    : value.toUpperCase(),
            }))}
            onChange={handleOutputFormatChange}
          />
        </fieldset>
      )}
      <ImageProviderSettings
        surface={surface}
        disabled={disabled}
        model={currentModel}
        value={outputOptions}
        mode={imageMode}
        quality={quality}
        onChange={handleOutputOptionsChange}
      />
      <ImageSizeControls
        surface={surface}
        disabled={disabled}
        imageMode={imageMode}
        ratio={ratio}
        resolution={resolution}
        customRatio={customRatio}
        sizeError={sizeError}
        dimensions={dimensions}
        outputOptions={outputOptions}
        currentModel={currentModel}
        choices={choices}
        handleAspectRatioChange={handleAspectRatioChange}
        handleCustomRatioChange={handleCustomRatioChange}
      />
      {sizeError && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {sizeError}
        </p>
      )}
    </>
  );
}
