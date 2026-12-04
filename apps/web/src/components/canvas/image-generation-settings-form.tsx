"use client";
import { ImageProviderSettings } from "../../providers/image-settings";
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
  const formatGrid =
    choices.formats.length === 2
      ? "grid-cols-2"
      : choices.formats.length >= 5
        ? "grid-cols-5"
        : choices.formats.length === 4
          ? "grid-cols-4"
          : "grid-cols-3";
  return (
    <>
      {choices.resolutions.length > 0 && (
        <fieldset className="mb-5">
          <legend className="mb-2 text-xs font-medium">清晰度</legend>
          <div className="grid grid-cols-4 gap-2">
            {choices.resolutions.map((value) => {
              const label = value === "auto" ? "自动" : value.toUpperCase();
              return (
                <button
                  disabled={disabled}
                  key={value}
                  type="button"
                  aria-label={`清晰度 ${label}`}
                  aria-pressed={resolution === value}
                  onClick={() => handleResolutionChange(value)}
                  className={`h-8 rounded-full border text-xs transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${resolution === value ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      {currentModel?.optionsProvider !== "zhenzhen" &&
        choices.qualities.length > 0 && (
          <fieldset>
            <legend className="mb-2 text-xs font-medium">质量</legend>
            <div className="grid grid-cols-4 gap-2">
              {QUALITIES.filter((option) =>
                choices.qualities.includes(option.value),
              ).map((option) => (
                <button
                  disabled={disabled}
                  key={option.value}
                  type="button"
                  aria-pressed={quality === option.value}
                  onClick={() => handleQualityChange(option.value)}
                  className={`h-8 rounded-full border text-xs transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${quality === option.value ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>
        )}
      {!!currentModel?.imageCapabilities?.thinkingLevels?.length && (
        <fieldset className="mb-5">
          <legend className="mb-2 text-xs font-medium">思考等级</legend>
          <div className="grid grid-cols-3 gap-2">
            {THINKING_LEVELS.filter((option) =>
              currentModel.imageCapabilities?.thinkingLevels?.includes(
                option.value,
              ),
            ).map((option) => (
              <button
                disabled={disabled}
                key={option.value}
                type="button"
                aria-pressed={thinkingLevel === option.value}
                onClick={() => handleThinkingLevelChange(option.value)}
                className={`h-8 rounded-md border text-xs transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${thinkingLevel === option.value ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {choices.formats.length > 0 && (
        <fieldset className="mt-5">
          <legend className="mb-2 text-xs font-medium">输出格式</legend>
          <div className={`grid ${formatGrid} gap-1 rounded-lg bg-muted p-1`}>
            {choices.formats.map((format) => (
              <button
                disabled={disabled}
                key={format}
                type="button"
                aria-pressed={(outputFormat ?? "png") === format}
                onClick={() => handleOutputFormatChange(format)}
                className={`h-8 rounded-md text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${(outputFormat ?? "png") === format ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {format === "jpg"
                  ? "JPEG"
                  : format === "webp"
                    ? "WebP"
                    : format.toUpperCase()}
              </button>
            ))}
          </div>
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
