import { Link2 } from "lucide-react";
import { Input } from "../ui/input";
import type { ImageGeneratorControlsProps } from "./image-generator-controls";

const RATIO_PRESETS: readonly [string, string][] = [
  ["square", "1:1"],
  ["landscape", "3:2"],
  ["portrait", "2:3"],
  ["landscape43", "4:3"],
  ["portrait43", "3:4"],
  ["story", "9:16"],
  ["wide", "16:9"],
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
>) {
  const usesAspectRatio =
    currentModel?.optionsProvider === "zhenzhen" ||
    currentModel?.optionsProvider === "gemini" ||
    currentModel?.imageCapabilities?.requestFields?.includes("aspect_ratio") ||
    (choices.resolutions.length === 1 && choices.resolutions[0] === "auto");
  const ratioOptions = usesAspectRatio
    ? Object.entries(choices.ratios).map(
        ([key, value]) => [key, value] as const,
      )
    : RATIO_PRESETS.filter(
        ([presetRatio]) => presetRatio in choices.ratios,
      ).map(([key, label]) => [key, choices.ratios[key] ?? label] as const);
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
          {ratioOptions.map(([presetRatio, label]) => {
            const selected = ratio === presetRatio;
            const [w = 1, h = 1] = (choices.ratios[presetRatio] ?? presetRatio)
              .split(":")
              .map(Number);
            return (
              <button
                key={label}
                type="button"
                aria-pressed={selected}
                onClick={() => handleAspectRatioChange(presetRatio)}
                className={`flex h-[70px] flex-col items-center justify-center gap-2 rounded-xl border text-[11px] transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${selected ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
              >
                <span
                  aria-hidden="true"
                  className="rounded-[3px] border-[1.5px] border-current"
                  style={{
                    width: 16 * Math.min(w / h, 1),
                    height: 16 * Math.min(h / w, 1),
                  }}
                />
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
        </div>
      </details>
    </>
  );
}
