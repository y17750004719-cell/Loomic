"use client";
import { Popover } from "@base-ui/react/popover";
import type { ImageOutputOptions, ImageThinkingLevel } from "@loomic/shared";
import { Check, ChevronDown, Link2, X } from "lucide-react";
import type { ReactNode } from "react";
import {
  getProviderModelGroupLabel,
  groupProviderModels,
} from "../../lib/model-grouping";
import type { ImageModelInfo } from "../../lib/server-api";
import type { getImageParameterChoices } from "../../providers/image-options";
import { getImageOutputSummary } from "../../providers/image-options";
import type { ImageSettingsValue } from "../../providers/image-options";
import { ImageProviderSettings } from "../../providers/image-settings";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { ImageSizeControls } from "./image-size-controls";

export const imageGeneratorDropdownClass =
  "flex h-8 min-w-0 items-center rounded-lg px-2 text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

export function ImageGeneratorDropdownLabel({
  children,
}: { children: ReactNode }) {
  return (
    <>
      <span className="truncate">{children}</span>
      <ChevronDown
        aria-hidden="true"
        className="h-3 w-3 shrink-0 text-muted-foreground"
      />
    </>
  );
}

const QUALITIES = [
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

export type ImageGeneratorControlsProps = {
  model: string;
  ratio: string;
  resolution: string;
  customRatio: string;
  sizeError: string | null;
  dimensions: { width: number; height: number } | undefined;
  quality: string;
  thinkingLevel: ImageThinkingLevel;
  outputFormat: ImageOutputOptions["outputFormat"];
  outputOptions: ImageSettingsValue;
  loading: boolean;
  prompt: string;
  models: ImageModelInfo[];
  currentModel: ImageModelInfo | undefined;
  choices: ReturnType<typeof getImageParameterChoices>;
  handleAspectRatioChange: (ratio: string, resolution?: string) => void;
  handleCustomRatioChange: (ratio: string) => void;
  handleResolutionChange: (resolution: string) => void;
  handleQualityChange: (quality: string) => void;
  handleThinkingLevelChange: (level: ImageThinkingLevel) => void;
  handleOutputFormatChange: (format: string) => void;
  handleOutputOptionsChange: (options: ImageSettingsValue) => void;
  handleModelChange: (model: string) => void;
  uploading: boolean;
  handleGenerate: () => void;
  portalContainer?: HTMLElement | null;
};
export function ImageGeneratorControls({
  model,
  ratio,
  resolution,
  customRatio,
  sizeError,
  dimensions,
  quality,
  thinkingLevel,
  outputFormat,
  outputOptions,
  loading,
  prompt,
  models,
  currentModel,
  choices,
  handleAspectRatioChange,
  handleCustomRatioChange,
  handleResolutionChange,
  handleQualityChange,
  handleThinkingLevelChange,
  handleOutputFormatChange,
  handleOutputOptionsChange,
  handleModelChange,
  uploading,
  handleGenerate,
  portalContainer,
}: ImageGeneratorControlsProps) {
  const formatGrid =
    choices.formats.length >= 5
      ? "grid-cols-5"
      : choices.formats.length === 4
        ? "grid-cols-4"
        : "grid-cols-3";
  const modelGroups = groupProviderModels(models);
  return (
    <>
      <Popover.Root>
        <Popover.Trigger
          aria-label="图像设置"
          className={`${imageGeneratorDropdownClass} gap-1`}
        >
          <ImageGeneratorDropdownLabel>
            {getImageOutputSummary(currentModel, outputOptions, quality) ??
              `${choices.qualities.length ? `${QUALITIES.find((option) => option.value === quality)?.label ?? quality} · ` : ""}${resolution === "auto" ? "auto" : `${ratio === "custom" ? customRatio : (choices.ratios[ratio] ?? ratio)} · ${resolution.toUpperCase()}`}`}
          </ImageGeneratorDropdownLabel>
        </Popover.Trigger>
        <Popover.Portal container={portalContainer}>
          <Popover.Positioner
            side="top"
            align="start"
            sideOffset={10}
            className="z-[110]"
          >
            <Popover.Popup className="max-h-[min(600px,var(--available-height))] w-[304px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-card outline-none">
              <div className="mb-4 flex items-center justify-between">
                <Popover.Title className="text-sm font-semibold">
                  图像设置
                </Popover.Title>
                <Popover.Close
                  aria-label="关闭图像设置"
                  className="rounded p-1 text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </Popover.Close>
              </div>
              {choices.resolutions.length > 0 && (
                <fieldset className="mb-5">
                  <legend className="mb-2 text-xs font-medium">清晰度</legend>
                  <div className="grid grid-cols-4 gap-2">
                    {choices.resolutions.map((value) => {
                      const label =
                        value === "auto" ? "自动" : value.toUpperCase();
                      return (
                        <button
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
                  <div
                    className={`grid ${formatGrid} gap-1 rounded-lg bg-muted p-1`}
                  >
                    {choices.formats.map((format) => (
                      <button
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
                model={currentModel}
                value={outputOptions}
                quality={quality}
                onChange={handleOutputOptionsChange}
              />
              <ImageSizeControls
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
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>

      <div className="flex min-w-0 items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="选择图像模型"
            className={`${imageGeneratorDropdownClass} gap-1.5`}
          >
            {currentModel?.iconUrl && (
              <img
                src={currentModel.iconUrl}
                alt=""
                className="h-3.5 w-3.5 shrink-0 rounded-full"
              />
            )}
            <ImageGeneratorDropdownLabel>
              {currentModel?.displayName ??
                model.split(":").pop()?.split("/").pop()}
            </ImageGeneratorDropdownLabel>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="end"
            sideOffset={8}
            positionerClassName="z-[110]"
            className="w-[260px] max-w-[calc(100vw-24px)]"
          >
            {[...modelGroups].map(([key, group]) =>
              (() => {
                const firstModel = group[0];
                if (!firstModel) return null;
                return (
                  <DropdownMenuGroup key={key}>
                    <DropdownMenuLabel className="px-2 py-1 text-[10px] uppercase tracking-wider text-muted-foreground/60">
                      {getProviderModelGroupLabel(firstModel)}
                    </DropdownMenuLabel>
                    {group.map((m) => (
                      <DropdownMenuItem
                        key={m.id}
                        onClick={() => handleModelChange(m.id)}
                        className="text-xs"
                      >
                        {m.iconUrl && (
                          <img
                            src={m.iconUrl}
                            alt=""
                            className="h-3.5 w-3.5 rounded-full"
                          />
                        )}
                        <span className="flex-1">{m.displayName}</span>
                        {m.id === model && (
                          <Check aria-hidden="true" className="h-3 w-3" />
                        )}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                );
              })(),
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <GenerateButton
          label="生成图片"
          run={handleGenerate}
          loading={loading}
          disabled={!prompt.trim() || !!sizeError || uploading}
        />
      </div>
    </>
  );
}

export function GenerateButton({
  label,
  run,
  disabled,
  loading,
}: {
  label: string;
  run(): void;
  disabled: boolean;
  loading: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={run}
      disabled={disabled || loading}
      className="flex h-8 min-w-12 items-center justify-center gap-1 rounded-full bg-primary p-2 text-primary-foreground transition-colors hover:bg-primary/80 hover:accent-glow disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
    >
      {loading ? (
        <div className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />
      ) : (
        <svg
          aria-hidden="true"
          className="h-3.5 w-[9.3px] shrink-0"
          viewBox="0 0 8 10"
          fill="currentColor"
        >
          <path d="M6.9 4.36H5.385V.76c0-.84-.447-1.01-.991-.38L4 .835.677 4.685c-.457.525-.265.955.422.955h1.517v3.6c0 .84.446 1.01.991.38L4 9.165l3.323-3.85c.456-.525.265-.955-.422-.955" />
        </svg>
      )}
    </button>
  );
}
