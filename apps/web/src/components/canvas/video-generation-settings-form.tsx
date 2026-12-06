"use client";
import {
  ResolutionPicker,
  SegmentedPlatePicker,
} from "../ui/motif/resolution-picker";
import type { VideoGeneratorControlsProps } from "./video-generator-controls";

export const VIDEO_ASPECT_RATIOS = ["16:9", "9:16"] as const;

export function VideoGenerationSettingsForm({
  surface = "canvas",
  disabled = false,
  providerSettings,
  aspectRatio,
  duration,
  resolution,
  currentModel,
  durationOptions,
  resolutionOptions,
  handleAspectRatioChange,
  handleDurationChange,
  handleResolutionChange,
  enableAudio,
  handleAudioChange,
}: Pick<
  VideoGeneratorControlsProps,
  | "providerSettings"
  | "aspectRatio"
  | "duration"
  | "resolution"
  | "currentModel"
  | "durationOptions"
  | "resolutionOptions"
  | "handleAspectRatioChange"
  | "handleDurationChange"
  | "handleResolutionChange"
  | "enableAudio"
  | "handleAudioChange"
> & { surface?: "canvas" | "preference"; disabled?: boolean }) {
  return (
    <>
      {providerSettings ?? (
        <>
          <fieldset className="mb-3">
            <legend className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {surface === "preference" ? "宽高比" : "Aspect Ratio"}
            </legend>
            <SegmentedPlatePicker
              value={aspectRatio}
              options={
                currentModel?.limits?.allowedAspectRatios ?? VIDEO_ASPECT_RATIOS
              }
              onChange={handleAspectRatioChange}
              disabled={disabled}
              size="sm"
            />
          </fieldset>
          {currentModel?.limits?.durationMode !== "auto" &&
            durationOptions.length > 0 && (
              <fieldset>
                <legend className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {surface === "preference" ? "时长" : "Duration"}
                </legend>
                <SegmentedPlatePicker
                  value={String(duration)}
                  options={durationOptions.map((seconds) => ({
                    value: String(seconds),
                    label: `${seconds}s`,
                  }))}
                  onChange={(seconds) => handleDurationChange(Number(seconds))}
                  disabled={disabled}
                  size="sm"
                />
              </fieldset>
            )}
          {resolutionOptions.length > 0 && (
            <fieldset className="mt-3">
              <legend className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {surface === "preference" ? "清晰度" : "Resolution"}
              </legend>
              <ResolutionPicker
                value={resolution}
                options={resolutionOptions.map((value) => ({
                  value,
                  label:
                    currentModel?.pricing?.rates.find(
                      (rate) => rate.resolution === value,
                    )?.displayResolution ?? value,
                }))}
                onChange={handleResolutionChange}
                disabled={disabled}
                size="sm"
              />
            </fieldset>
          )}
          {currentModel?.capabilities?.audio &&
            currentModel.capabilities.audioToggle !== false &&
            handleAudioChange && (
              <label className="mt-3 flex items-center gap-2 text-xs">
                <input
                  disabled={disabled}
                  type="checkbox"
                  checked={enableAudio ?? true}
                  onChange={(event) => handleAudioChange(event.target.checked)}
                />{" "}
                生成音频
              </label>
            )}
        </>
      )}
    </>
  );
}
