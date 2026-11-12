import { Link2 } from "lucide-react";
import { Input } from "../ui/input";
import type { ImageGeneratorControlsProps } from "./image-generator-controls";

const SIZE_PRESETS: readonly [string, string, string][] = [
  ["square", "1k", "1:1"],
  ["landscape", "1k", "3:2"],
  ["portrait", "1k", "2:3"],
  ["landscape43", "1k", "4:3"],
  ["portrait43", "1k", "3:4"],
  ["story", "1k", "9:16"],
  ["square", "2k", "1:1(2k)"],
  ["wide", "2k", "16:9(2k)"],
  ["story", "2k", "9:16(2k)"],
  ["wide", "4k", "16:9(4k)"],
  ["story", "4k", "9:16(4k)"],
  ["square", "auto", "auto"],
];

export function ImageSizeControls({
  ratio,
  resolution,
  customRatio,
  sizeError,
  dimensions,
  outputOptions,
  currentModel,
  choices,
  handleAspectRatioChange,
  handleCustomRatioChange,
  handleResolutionChange,
}: Pick<
  ImageGeneratorControlsProps,
  | "ratio"
  | "resolution"
  | "customRatio"
  | "sizeError"
  | "dimensions"
  | "outputOptions"
  | "currentModel"
  | "choices"
  | "handleAspectRatioChange"
  | "handleCustomRatioChange"
  | "handleResolutionChange"
>) {
  const exactSize = (
    outputOptions.providerOptions?.openai as { size?: string } | undefined
  )?.size;
  const automaticSize = exactSize
    ? exactSize === "auto"
    : resolution === "auto";
  return (
    <>
      <div className="mt-5">
        <p
          className="mb-2 text-xs font-medium"
          title="尺寸随比例联动，实际输出以模型结果为准"
        >
          尺寸
        </p>
        <div className="flex items-center gap-2" aria-live="polite">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-muted/60 px-3">
            <span aria-hidden="true" className="text-xs text-muted-foreground">
              W
            </span>
            <input
              aria-label="宽度"
              readOnly
              value={automaticSize ? "auto" : (dimensions?.width ?? "—")}
              className="h-9 w-full min-w-0 bg-transparent text-xs outline-none"
            />
          </label>
          <Link2
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
          />
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-muted/60 px-3">
            <span aria-hidden="true" className="text-xs text-muted-foreground">
              H
            </span>
            <input
              aria-label="高度"
              readOnly
              value={automaticSize ? "auto" : (dimensions?.height ?? "—")}
              className="h-9 w-full min-w-0 bg-transparent text-xs outline-none"
            />
          </label>
        </div>
      </div>
      <fieldset className="mt-5">
        <legend className="mb-2 text-xs font-medium">宽高比</legend>
        <div className="grid grid-cols-4 gap-2">
          {(currentModel?.optionsProvider === "zhenzhen" ||
          currentModel?.optionsProvider === "gemini"
            ? Object.entries(choices.ratios).map(
                ([key, value]): [string, string, string] => [
                  key,
                  resolution,
                  value,
                ],
              )
            : SIZE_PRESETS.filter(
                ([presetRatio, presetResolution]) =>
                  presetRatio in choices.ratios &&
                  choices.resolutions.includes(presetResolution),
              )
          )
            .filter(([, value]) => choices.resolutions.includes(value))
            .map(([presetRatio, presetResolution, label]) => {
              const selected =
                resolution === presetResolution &&
                (resolution === "auto" || ratio === presetRatio);
              const [w = 1, h = 1] = (
                choices.ratios[presetRatio] ?? presetRatio
              )
                .split(":")
                .map(Number);
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    handleAspectRatioChange(presetRatio, presetResolution)
                  }
                  className={`flex h-[70px] flex-col items-center justify-center gap-2 rounded-xl border text-[11px] transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${selected ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
                >
                  {presetResolution !== "auto" && (
                    <span
                      aria-hidden="true"
                      className="rounded-[3px] border-[1.5px] border-current"
                      style={{
                        width: 16 * Math.min(w / h, 1),
                        height: 16 * Math.min(h / w, 1),
                      }}
                    />
                  )}
                  {label}
                </button>
              );
            })}
        </div>
      </fieldset>
      <details
        className="mt-3 text-xs text-muted-foreground"
        open={ratio === "custom" || undefined}
      >
        <summary className="w-fit cursor-pointer rounded py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          自定义比例
        </summary>
        <div className="mt-2 flex gap-2">
          <Input
            aria-label="自定义宽高比"
            aria-invalid={!!sizeError}
            value={customRatio}
            onChange={(event) => handleCustomRatioChange(event.target.value)}
            placeholder="16:9 或 1.78"
            className="h-8 min-w-0 flex-1 text-xs"
          />
          <select
            aria-label="分辨率"
            value={resolution}
            onChange={(event) => handleResolutionChange(event.target.value)}
            className="h-8 rounded-md border border-border bg-popover px-2 text-xs text-foreground"
          >
            {choices.resolutions.map((value) => (
              <option key={value} value={value}>
                {value === "auto" ? "auto" : value.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
      </details>
    </>
  );
}
