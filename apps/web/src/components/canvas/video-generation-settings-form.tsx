"use client";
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
          <div className="mb-3">
            <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {surface === "preference" ? "宽高比" : "Aspect Ratio"}
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                currentModel?.limits?.allowedAspectRatios ?? VIDEO_ASPECT_RATIOS
              ).map((r) => (
                <button
                  disabled={disabled}
                  key={r}
                  type="button"
                  aria-pressed={r === aspectRatio}
                  onClick={() => handleAspectRatioChange(r)}
                  className={`rounded-lg px-3 py-1 text-xs transition-colors ${
                    r === aspectRatio
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:bg-muted/60"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {surface === "preference" ? "时长" : "Duration"}
            </div>
            <div className="flex flex-wrap gap-1">
              {(currentModel?.limits?.durationMode === "auto"
                ? []
                : durationOptions
              ).map((d) => (
                <button
                  disabled={disabled}
                  key={d}
                  type="button"
                  aria-pressed={d === duration}
                  onClick={() => handleDurationChange(d)}
                  className={`rounded-lg px-3 py-1 text-xs transition-colors ${
                    d === duration
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:bg-muted/60"
                  }`}
                >
                  {d}s
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3">
            <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {surface === "preference" ? "清晰度" : "Resolution"}
            </div>
            <div className="flex gap-1">
              {resolutionOptions.map((value) => {
                const providerLabel = currentModel?.pricing?.rates.find(
                  (rate) => rate.resolution === value,
                )?.displayResolution;
                return (
                  <button
                    disabled={disabled}
                    key={value}
                    type="button"
                    aria-pressed={value === resolution}
                    onClick={() => handleResolutionChange(value)}
                    className={`rounded-lg px-3 py-1 text-xs transition-colors ${
                      value === resolution
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted/60"
                    }`}
                  >
                    {providerLabel ?? value}
                  </button>
                );
              })}
            </div>
          </div>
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
